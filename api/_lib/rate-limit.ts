/**
 * 登录尝试的频率限制。
 *
 * 诚实说明其局限：Serverless 实例是无状态且随时重建的，这份内存计数只在
 * 单个热实例内生效，不能当作强防护。它真正的作用是抬高在线暴力破解的成本；
 * 主力防线是 scrypt 的算力开销（每次尝试 50–150ms）加足够长的随机密钥。
 * 自部署者若需要更强保证，可在前置层（Vercel WAF / Cloudflare / nginx）再加规则。
 *
 * 这里必须守住两条硬边界，否则它会从「防护」变成「漏洞」：
 *   1. 客户端 IP 的取值来源必须显式选择（见 trustForwardedFor）。若无条件信任
 *      x-forwarded-for，攻击者每次换个头的值就是一个新身份 —— 限流完全失效。
 *   2. 桶的容量必须有硬上限。只清理过期项是不够的：伪造 IP 会持续注入新键，
 *      于是这个 Map 变成一个**未认证的内存增长入口**，比不限流更糟。
 */
import { ApiError, type ApiRequest } from './http.ts'

const WINDOW_MS = 10 * 60 * 1000
const MAX_ATTEMPTS = 8

/** 桶数量的硬上限。达到后按最早出现时间淘汰。 */
const MAX_BUCKETS = 2000

interface Bucket {
  count: number
  firstAt: number
  blockedUntil: number
}

const buckets = new Map<string, Bucket>()

/**
 * 是否信任 `x-forwarded-for`。
 *
 * 默认只在 Vercel 上信任 —— 平台会覆写这个头，客户端无法伪造。
 * 其它宿主（docker、裸 Node、自建反代）必须由部署者显式声明，
 * 因为「反代是否覆写该头」是部署者才知道的事实。
 * 猜错的代价是限流形同虚设，所以默认取更保守的一侧。
 */
function trustForwardedFor(): boolean {
  const raw = process.env.TRUST_FORWARDED_FOR
  if (raw === undefined || raw === '') return process.env.VERCEL === '1'
  return raw === '1' || raw.toLowerCase() === 'true'
}

/** 取客户端 IP */
export function clientIp(req: ApiRequest): string {
  if (trustForwardedFor()) {
    const forwarded = req.headers['x-forwarded-for']
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded
    if (typeof raw === 'string' && raw !== '') {
      const first = raw.split(',')[0]?.trim()
      if (first) return first
    }
  }
  return req.socket?.remoteAddress ?? 'unknown'
}

/** 清掉过期项；若仍然达到硬上限，按最早出现时间淘汰最旧的一批。 */
function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.blockedUntil <= now && now - bucket.firstAt > WINDOW_MS) buckets.delete(key)
  }
  if (buckets.size < MAX_BUCKETS) return

  const oldest = [...buckets.entries()].sort((a, b) => a[1].firstAt - b[1].firstAt)
  const dropCount = buckets.size - MAX_BUCKETS + 1
  for (let i = 0; i < dropCount; i += 1) {
    const entry = oldest[i]
    if (entry) buckets.delete(entry[0])
  }
}

export function assertLoginAllowed(req: ApiRequest, now = Date.now()): void {
  const key = clientIp(req)
  const bucket = buckets.get(key)
  if (!bucket) return

  if (bucket.blockedUntil > now) {
    const seconds = Math.ceil((bucket.blockedUntil - now) / 1000)
    throw new ApiError(429, `尝试过于频繁，请 ${seconds} 秒后再试。`, 'rate_limited')
  }
  if (now - bucket.firstAt > WINDOW_MS) buckets.delete(key)
}

export function recordLoginFailure(req: ApiRequest, now = Date.now()): void {
  prune(now)
  const key = clientIp(req)
  const bucket = buckets.get(key)

  if (!bucket || now - bucket.firstAt > WINDOW_MS) {
    buckets.set(key, { count: 1, firstAt: now, blockedUntil: 0 })
    return
  }

  bucket.count += 1
  if (bucket.count >= MAX_ATTEMPTS) {
    bucket.blockedUntil = now + WINDOW_MS
    bucket.count = 0
    bucket.firstAt = now
  }
}

export function recordLoginSuccess(req: ApiRequest): void {
  buckets.delete(clientIp(req))
}
