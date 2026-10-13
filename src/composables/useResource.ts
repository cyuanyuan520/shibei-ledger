/** 异步资源状态与缓存管理，仅允许最新请求更新结果。 */
import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, type ComputedRef, type Ref } from 'vue'
import { ApiError } from '@/lib/api'
import { readCache, writeCache } from '@/lib/resource-cache'

export interface Resource<T> {
  data: Ref<T | null>
  error: Ref<string | null>
  loading: Ref<boolean>
  /** 首次加载尚未完成（用于区分「初次骨架」与「切页时的旧数据」） */
  initial: Ref<boolean>
  /** 当前数据来自缓存，等待请求更新。 */
  stale: Ref<boolean>
  load: () => Promise<void>
}

/** 动态缓存键须包含所有影响响应的参数，如月份、条数与时间范围。 */
export type CacheKey = string | (() => string)

/** 用集合统计缓存待更新的资源，避免重复计数。 */
const staleIds = ref<ReadonlySet<symbol>>(new Set())
export const staleCount: ComputedRef<number> = computed(() => staleIds.value.size)

const loadingIds = ref<ReadonlySet<symbol>>(new Set())
export const loadingCount: ComputedRef<number> = computed(() => loadingIds.value.size)

/** 提供缓存键时先展示缓存，再请求最新数据。 */
export function useResource<T>(fetcher: () => Promise<T>, cacheKey?: CacheKey): Resource<T> {
  const data = shallowRef<T | null>(null)
  const error = ref<string | null>(null)
  const loading = ref(false)
  const initial = ref(true)
  const stale = ref(false)

  // 每次请求递增。只有最后一次发出的请求有权写入结果。
  let sequence = 0
  let disposed = false

  // 仅在键变化或无数据时读取缓存，避免刷新时覆盖新数据。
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

  const setLoading = (on: boolean): void => {
    loading.value = on
    if (loadingIds.value.has(id) === on) return
    const next = new Set(loadingIds.value)
    if (on) next.add(id)
    else next.delete(id)
    loadingIds.value = next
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

  /* 同步读取缓存填充首帧，有数据时不再显示初始骨架。 */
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
  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      sequence += 1
      setLoading(false)
      setStale(false)
    })
  }

  fillFromCache()

  async function load(): Promise<void> {
    if (disposed) return
    const key = resolveKey()
    const current = ++sequence
    setLoading(true)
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
      // 请求失败时不继续展示旧缓存。
      setStale(false)
      // 无数据时保留 initial；视图必须优先显示错误分支。
    } finally {
      if (current === sequence) setLoading(false)
    }
  }

  return { data, error, loading, initial, stale, load }
}
