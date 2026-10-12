/**
 * 资源缓存 —— 「先给旧的，同时去要新的」。
 *
 * ── 为什么需要它 ──────────────────────────────────────────────────────
 *
 * iOS 会在 web app 切到后台时**丢弃进程**（这是系统行为，不是 bug）：
 *
 *   in iOS, every time after PWA app goes background, it is initialized
 *   and every condition is crushed like it is reloaded.
 *
 * 于是从后台回来 = 一次完整的冷启动。而本项目冷启动要：
 *
 *   ① 问一次会话是否有效（冷启动的 Neon 实测可超过 3 秒）
 *   ② 路由守卫里等一次周期记账补生成（实测这一页 2800ms vs 其他页 316ms）
 *
 * 结果是从后台切回来要盯着首屏看三秒。**系统行为我们改不了，
 * 但那三秒里显示什么完全由我们决定。**
 *
 * ── 三条纪律 ─────────────────────────────────────────────────────────
 *
 * 1. **缓存只用来填首次绘制，绝不替代请求。** 读到缓存之后紧接着就发请求，
 *    所以最坏情况是「先看到 1 秒前的数」而不是「看到过期的数」。
 *
 * 2. **任何缓存故障都不能让应用挂掉。** 配额满、JSON 坏了、localStorage 被禁
 *    —— 全部当作「没有缓存」。一个记账应用因为读不了缓存而打不开，
 *    比慢三秒严重得多。
 *
 * 3. **登出时必须清空。** 桌面端上第二个人打开浏览器会看到第一个人的账目。
 *    这不是性能问题，是数据泄露。
 */

/** 版本前缀。改了 payload 结构就升它，旧缓存自然失效。 */
const PREFIX = 'shibei.cache.v1.'

/**
 * 单个条目的大小上限。
 *
 * localStorage 通常只有 5MB，而且它是**同步**的 —— 写一个几 MB 的值
 * 会阻塞主线程，那正好抵消掉缓存带来的好处。
 */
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

/**
 * 读一条缓存。
 *
 * 坏数据一律当作「没有」，而不是抛错 —— 缓存的形状可能因为一次改版本、
 * 一次手工改动、或者别的代码用了同一个键而变。**它不值得让应用挂掉。**
 */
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

/**
 * 写一条缓存。
 *
 * 满了就丢最旧的那几条再试一次；还是不行就放弃 —— **写不进去不是错误**。
 */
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

/**
 * 清空全部缓存。**登出时必须调用。**
 *
 * 桌面端上「换个人打开浏览器」是常见的事，而我们的访问口令是长期有效的 ——
 * 不清的话，第二个人会看到第一个人的账目，且没有任何提示。
 */
export function clearResourceCache(): void {
  const store = storage()
  if (!store) return
  for (const key of listKeys(store)) store.removeItem(key)
}

/** 只给测试用：当前缓存了几条 */
export function cacheEntryCount(): number {
  const store = storage()
  return store ? listKeys(store).length : 0
}
