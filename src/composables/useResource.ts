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
import { ref, shallowRef, type Ref } from 'vue'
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
 * @param fetcher  发请求
 * @param cacheKey 给了就用「先给旧的，同时去要新的」—— 见 lib/resource-cache.ts。
 *                 不给则行为与以前完全一致（有些资源不值得缓存）。
 */
export function useResource<T>(fetcher: () => Promise<T>, cacheKey?: string): Resource<T> {
  const data = shallowRef<T | null>(null)
  const error = ref<string | null>(null)
  const loading = ref(false)
  const initial = ref(true)
  const stale = ref(false)

  // 每次请求递增。只有最后一次发出的请求有权写入结果。
  let sequence = 0

  /*
   * ★ 同步读一次缓存，把首帧直接填上。
   *
   * 这一步必须是**同步**的：只要 await 一次就会先渲染一帧空骨架，
   * 而那正是我们要消除的东西。localStorage 是同步 API，
   * 它平时被抱怨的「阻塞主线程」在这里恰好是优点。
   *
   * `initial` 同时置 false：缓存里有内容，就不该再画骨架。
   */
  if (cacheKey) {
    const cached = readCache<T>(cacheKey)
    if (cached !== null) {
      data.value = cached
      initial.value = false
      stale.value = true
    }
  }

  async function load(): Promise<void> {
    const current = ++sequence
    loading.value = true
    error.value = null

    try {
      const result = await fetcher()
      if (current !== sequence) return
      data.value = result
      initial.value = false
      stale.value = false
      if (cacheKey) writeCache(cacheKey, result)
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
      stale.value = false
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
