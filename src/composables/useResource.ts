/**
 * 异步资源。
 *
 * 三个必须处理的现实：
 *   1. 加载中 —— Neon 冷启动实测可超过 3 秒，界面必须能说明「在等」。
 *   2. 失败 —— 要能被重试，而不是把用户留在一个空白页上。
 *   3. **竞态** —— 快速连点月份切换时，先发的请求可能后到。
 *      没有守卫的话，界面会显示「三月」的抬头配上「四月」的数字，
 *      而用户完全不知道哪一半是错的。
 */
import { computed, ref, shallowRef, type ComputedRef, type Ref } from 'vue'
import { ApiError } from '@/lib/api'
import { readCache, writeCache } from '@/lib/resource-cache'

export interface Resource<T> {
  data: Ref<T | null>
  error: Ref<string | null>
  loading: Ref<boolean>
  /** 首次加载尚未完成（用于区分「初次骨架」与「切页时的旧数据」） */
  initial: Ref<boolean>
  /**
   * 当前显示的是**缓存里的旧数据**，新请求还在路上。
   *
   * 只用来给用户一个「正在更新」的提示。它不会长时间为 true：
   * 请求一到就把数据换掉、它归 false；请求失败则显示错误。
   */
  stale: Ref<boolean>
  load: () => Promise<void>
}

/**
 * 一个资源的缓存键。
 *
 * ★ 用函数是因为**键依赖于月份**，而月份是会变的。
 *
 * 第一版写成 `cacheKey?: string`，接进视图时才发现：三个视图的 fetcher
 * 都是**调用时才读** `month.value`，而不是在 setup 时就定下来。
 * 一个静态字符串只能描述「一开始那个月」—— 切到十月再切回九月，
 * 缓存与手里那份数据就对不上了。而那种错不会报警：
 * 它只会安静地少命中一次，或者更糟——命中一个不相干的月份。
 *
 * 键里必须含**所有会改变响应内容的参数**（月份、limit、窗口长度）。
 * 少一个不报错，只是会拿另一份数据冒充这一份。
 */
export type CacheKey = string | (() => string)

/**
 * 当前有多少个资源正显示着「来自缓存、还没被服务器确认」的数据。
 *
 * 用 `Set` 而不是计数器：同一个实例反复置位不会重复计数。
 * 底部机台条上那条「正在更新」读它 —— 这样提示只写一处，
 * 而不是三个视图各写一遍。
 */
const staleIds = ref<ReadonlySet<symbol>>(new Set())
export const staleCount: ComputedRef<number> = computed(() => staleIds.value.size)

/**
 * @param fetcher  发请求
 * @param cacheKey 给了就用「先给旧的，同时去要新的」—— 见 lib/resource-cache.ts。
 *                 不给则行为与以前完全一致（有些资源不值得缓存）。
 */
export function useResource<T>(fetcher: () => Promise<T>, cacheKey?: CacheKey): Resource<T> {
  const data = shallowRef<T | null>(null)
  const error = ref<string | null>(null)
  const loading = ref(false)
  const initial = ref(true)
  const stale = ref(false)

  // 每次请求递增。只有最后一次发出的请求有权写入结果。
  let sequence = 0

  /*
   * ★ 手里这份数据对应哪个键。
   *
   * 没有它就会有这样一条路径：手动刷新时 `data` 里已经是**新**数据，
   * 而「先填一帧缓存」会把**旧**的重新盖上去 —— 界面往回跳一下。
   * 只在键变了（或还没有数据）的时候才允许缓存接管。
   */
  let dataKey: string | null = null

  // 这个实例在全局集合里的身份
  const id = Symbol('resource')

  const setStale = (on: boolean): void => {
    stale.value = on
    if (staleIds.value.has(id) === on) return
    const next = new Set(staleIds.value)
    if (on) next.add(id)
    else next.delete(id)
    staleIds.value = next
  }

  /**
   * 解析缓存键。
   *
   * ★ 键函数报错必须当成「没有缓存」，不能把错误抛出去。
   * 缓存是加速手段，一个记账应用因为它打不开是荒唐的。
   */
  const resolveKey = (): string | null => {
    if (!cacheKey) return null
    try {
      const key = typeof cacheKey === 'function' ? cacheKey() : cacheKey
      return key.length > 0 ? key : null
    } catch {
      return null
    }
  }

  /*
   * ★ 同步读一次缓存，把首帧直接填上。
   *
   * 这一步必须是**同步**的：只要 await 一次就会先渲染一帧空骨架，
   * 而那正是我们要消除的东西。localStorage 是同步 API，
   * 它平时被抱怨的「阻塞主线程」在这里恰好是优点。
   *
   * `initial` 同时置 false：缓存里有内容，就不该再画骨架。
   */
  const fillFromCache = (): void => {
    const key = resolveKey()
    if (key === null || key === dataKey) return
    const cached = readCache<T>(key)
    if (cached === null) return
    data.value = cached
    dataKey = key
    initial.value = false
    setStale(true)
  }

  fillFromCache()

  async function load(): Promise<void> {
    const key = resolveKey()
    const current = ++sequence
    loading.value = true
    error.value = null

    /*
     * ★ 每次加载都先填一帧，而不只是 setup 那一次。
     *
     * 月份切换会换一个键。从十月切回九月、或者 iOS 从后台把页面
     * 重新挂起来（那时 `useResource` 是全新的，setup 那次算数）——
     * 两条路径都要能一秒内出内容。
     */
    fillFromCache()

    try {
      const result = await fetcher()
      if (current !== sequence) return
      data.value = result
      dataKey = key
      initial.value = false
      setStale(false)
      if (key !== null) writeCache(key, result)
    } catch (err) {
      if (current !== sequence) return
      error.value = err instanceof ApiError ? err.message : '数据加载失败，请稍后重试。'
      /*
       * ★ 失败时**不**退回缓存继续显示。
       *
       * 缓存里是**上一次**的数字，而用户读到的会是「现在的」。
       * 一个记账应用把钱数显示得笃定而它是旧的，比报一个错严重得多 ——
       * 这正是本项目一直在打的那种仗（同一件事两个数字）。
       */
      setStale(false)
      /*
       * 注意：失败时**不**把 initial 置 false（有测试钉住这一点）。
       *
       * `initial` 的语义是「还没有任何数据」，而不是「请求已经结束」。
       * 失败之后依然没有数据，所以它继续为 true。
       *
       * 于是视图里有一条硬要求：**错误分支必须排在使用 initial 的分支之前**。
       *
       *   v-if="error"          ← 必须最先
       *   v-else-if="initial"
       *   v-else
       *
       * 写反了的症状很难查：报错信息已经拿到了、也存在 error 里，
       * 但界面永远轮不到它，用户看到的是无限旋转的「正在读取…」。
       * 而那个转圈看起来完全正常。
       */
    } finally {
      if (current === sequence) loading.value = false
    }
  }

  return { data, error, loading, initial, stale, load }
}
