/** PWA 后台更新清理旧缓存后，若命中失效动态分包则带冷却保护刷新页面恢复。 */

const RELOAD_KEY = 'shibei.chunk-reload-at'
const RELOAD_COOLDOWN_MS = 15_000

const CHUNK_ERROR_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading chunk .* failed/i

export function isChunkLoadError(error: unknown): boolean {
  if (error instanceof Error) {
    return CHUNK_ERROR_RE.test(error.message)
  }
  if (typeof error === 'string') {
    return CHUNK_ERROR_RE.test(error)
  }
  return false
}

export function recoverFromChunkError(
  targetPath?: string,
  options: {
    now?: number
    online?: boolean
    storage?: Pick<Storage, 'getItem' | 'setItem'>
    navigate?: (url: string) => void
  } = {},
): boolean {
  const online = options.online ?? (typeof navigator === 'undefined' ? true : navigator.onLine)
  if (!online) return false

  const now = options.now ?? Date.now()
  const storage = options.storage ?? (typeof sessionStorage === 'undefined' ? undefined : sessionStorage)
  try {
    const last = Number(storage?.getItem(RELOAD_KEY) ?? 0)
    if (Number.isFinite(last) && last > 0 && now - last < RELOAD_COOLDOWN_MS) {
      return false
    }
    storage?.setItem(RELOAD_KEY, String(now))
  } catch {
    // 隐私模式或存储受限时直接放行一次跳转，不阻塞恢复。
  }

  const navigate = options.navigate ?? ((url: string) => window.location.assign(url))
  navigate(targetPath || window.location.href)
  return true
}
