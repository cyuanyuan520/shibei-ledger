/** 缓存仅用于请求前展示，故障不阻断加载；退出登录时须清空。 */

/** 版本前缀。改了 payload 结构就升它，旧缓存自然失效。 */
const PREFIX = 'shibei.cache.v1.'

/** 限制单条缓存大小，避免同步存储阻塞主线程。 */
const MAX_ENTRY_BYTES = 192 * 1024

/** 最多留几条。超出时丢最旧的。 */
const MAX_ENTRIES = 8

interface Envelope<T> {
  /** 写入时间，毫秒 */
  at: number
  value: T
}

/** localStorage 在隐私模式、被策略禁用、或跨源 iframe 里会抛异常 */
function storage(): Storage | null {
  try {
    const probe = '__shibei_probe__'
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return window.localStorage
  } catch {
    return null
  }
}

function listKeys(store: Storage): string[] {
  const keys: string[] = []
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i)
    if (key?.startsWith(PREFIX)) keys.push(key)
  }
  return keys
}

/** 读取缓存，损坏数据按无缓存处理。 */
export function readCache<T>(key: string): T | null {
  const store = storage()
  if (!store) return null

  try {
    const raw = store.getItem(PREFIX + key)
    if (!raw) return null

    const parsed = JSON.parse(raw) as Envelope<T>
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.at !== 'number' ||
      !('value' in parsed)
    ) {
      // 形状不对：立刻删掉，免得每次启动都白解析一遍
      store.removeItem(PREFIX + key)
      return null
    }

    return parsed.value
  } catch {
    return null
  }
}

/** 写入时间；没有缓存或坏数据时返回 null。给「多久以前」的提示用。 */
export function cachedAt(key: string): number | null {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Envelope<unknown>
    return typeof parsed?.at === 'number' ? parsed.at : null
  } catch {
    return null
  }
}

/** 配额不足时删除旧缓存再重试，失败不阻断应用。 */
export function writeCache(key: string, value: unknown): void {
  const store = storage()
  if (!store) return

  let payload: string
  try {
    payload = JSON.stringify({ at: Date.now(), value } satisfies Envelope<unknown>)
  } catch {
    // 循环引用之类：不该发生，但发生了也不该炸
    return
  }
  if (payload.length > MAX_ENTRY_BYTES) return

  const put = () => store.setItem(PREFIX + key, payload)

  try {
    put()
  } catch {
    evictOldest(store)
    try {
      put()
    } catch {
      // 还是不行就放弃
    }
  }

  trimTo(store, MAX_ENTRIES)
}

function evictOldest(store: Storage): void {
  const entries = listKeys(store).map((full) => {
    let at = 0
    try {
      at = (JSON.parse(store.getItem(full) ?? '') as Envelope<unknown>)?.at ?? 0
    } catch {
      at = 0
    }
    return { full, at }
  })
  entries.sort((a, b) => a.at - b.at)
  for (const entry of entries.slice(0, Math.max(1, entries.length - MAX_ENTRIES + 1))) {
    store.removeItem(entry.full)
  }
}

function trimTo(store: Storage, max: number): void {
  const keys = listKeys(store)
  if (keys.length <= max) return
  evictOldest(store)
}

/** 按资源前缀清理缓存，省略前缀时清空全部资源。 */
export function clearResourceCache(prefix = ''): void {
  const store = storage()
  if (!store) return
  for (const key of listKeys(store)) {
    if (key.startsWith(PREFIX + prefix)) store.removeItem(key)
  }
}

/** 只给测试用：当前缓存了几条 */
export function cacheEntryCount(): number {
  const store = storage()
  return store ? listKeys(store).length : 0
}
