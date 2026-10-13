/** 单实例内存限流，不替代部署层防护；IP 来源须可信，计数桶须有容量上限。 */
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

/** Vercel 默认信任转发 IP，其他部署须显式配置可信代理。 */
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
