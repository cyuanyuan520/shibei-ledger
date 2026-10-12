/**
 * 异步资源。
 *
 * 三个必须处理的现实：
 *   1. 加载中 —— Neon 冷启动实测可超过 3 秒，界面必须能说明「在等」。
 *   2. 失败 —— 要能被重试，而不是把用户留在一个空白页上。
 *   3. **竞态** —— 快速连点月份切换时，先发的请求可能后到。
 *      没有守卫的话，界面会显示「三月」的抬头配上「四月」的数字。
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
   * 请求一到就把数据换掉、它归 false；请求失败则显示错误。
   */
  stale: Ref<boolean>
  load: () => Promise<void>
}

/**
 * 一个资源的缓存键。
 *
 * 用函数是因为键依赖于月份，而月份是会变的 —— fetcher 是**调用时才读**
 * `month.value`，一个静态字符串只能描述「一开始那个月」。
 *
 * 键里必须含**所有会改变响应内容的参数**（月份、limit、窗口长度）。
 * 少一个不报错，只会拿另一份数据冒充这一份。
 */
export type CacheKey = string | (() => string)

/**
 * 当前有多少个资源正显示着「来自缓存、还没被服务器确认」的数据。
 * 用 `Set` 而不是计数器：同一个实例反复置位不会重复计数。
 */
const staleIds = ref<ReadonlySet<symbol>>(new Set())
export const staleCount: ComputedRef<number> = computed(() => staleIds.value.size)

/**
 * @param fetcher  发请求
 * @param cacheKey 给了就用「先给旧的，同时去要新的」—— 见 lib/resource-cache.ts。
 *                 不给则行为与不带缓存时一致。
 */
export function useResource<T>(fetcher: () => Promise<T>, cacheKey?: CacheKey): Resource<T> {
  const data = shallowRef<T | null>(null)
  const error = ref<string | null>(null)
  const loading = ref(false)
  const initial = ref(true)
  const stale = ref(false)

  // 每次请求递增。只有最后一次发出的请求有权写入结果。
  let sequence = 0

  // 手里这份数据对应哪个键。只在键变了（或还没有数据）时才允许缓存接管，
  // 否则手动刷新会把已经拿到的新数据用旧的盖回去。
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

  /** 键函数报错一律当成「没有缓存」—— 缓存是加速手段，不该让应用打不开。 */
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
   * 同步读一次缓存，把首帧直接填上。
   *
   * 必须是**同步**的：只要 await 一次就会先渲染一帧空骨架。
   * localStorage 是同步 API，它平时被抱怨的「阻塞主线程」在这里恰好是优点。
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

    // 每次加载都先填一帧 —— 月份切换会换一个键，切回来时要能立即出内容。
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
       * 失败时**不**退回缓存继续显示：缓存里是上一次的数字，
       * 而用户读到的会是「现在的」。
       */
      setStale(false)
      /*
       * 失败时**不**把 initial 置 false。它的语义是「还没有任何数据」，
       * 而不是「请求已经结束」。
       *
       * 于是视图里有一条硬要求：**错误分支必须排在使用 initial 的分支之前**。
       *
       *   v-if="error"          ← 必须最先
       *   v-else-if="initial"
       *   v-else
       *
       * 写反了界面永远轮不到错误分支，用户看到的是无限旋转的「正在读取…」。
       */
    } finally {
      if (current === sequence) loading.value = false
    }
  }

  return { data, error, loading, initial, stale, load }
}
