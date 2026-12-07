/** 访问密钥按明文环境变量校验，会话由 HttpOnly 签名 Cookie 保存。 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { accessKey, cronSecret, sessionSecret, sessionTtlDays } from './env.ts'
import { ApiError, type ApiRequest, type ApiResponse } from './http.ts'

/** Cookie 名。带前缀，便于与自部署者同域部署的其它应用区分。 */
export const SESSION_COOKIE = 'sb_session'

const JWT_ISSUER = 'shibei-ledger'
const JWT_AUDIENCE = 'shibei-owner'

/** 先做固定长度摘要，再常量时间比较，长度不泄漏也不需要等长配置。 */
function digest(value: string): Buffer {
  return createHash('sha256').update(value.normalize('NFKC'), 'utf8').digest()
}

/** 校验访问密钥：两侧先取固定长度摘要，再常量时间比较。 */
export async function verifyAccessKey(candidate: string): Promise<boolean> {
  const plain = accessKey()
  if (plain === null) {
    throw new ApiError(
      500,
      '缺少环境变量 APP_ACCESS_KEY。请参考 .env.example 完成配置。',
      'missing_env',
    )
  }
  return timingSafeEqual(digest(candidate), digest(plain))
}

/** 校验定时任务密钥：与访问密钥互不干涉，可以单独轮换。 */
export async function verifyCronSecret(candidate: string): Promise<boolean> {
  const secret = cronSecret()
  if (secret === null) {
    throw new ApiError(
      500,
      '缺少环境变量 CRON_SECRET。定时任务需要它作为 Bearer 密钥，请参考 .env.example 配置。',
      'missing_env',
    )
  }
  return timingSafeEqual(digest(candidate), digest(secret))
}

function secretKey(): Uint8Array {
  return new TextEncoder().encode(sessionSecret())
}

/** 签发会话 token */
export async function issueSessionToken(): Promise<{ token: string; maxAge: number }> {
  const days = sessionTtlDays()
  const maxAge = Math.floor(days * 24 * 60 * 60)

  const token = await new SignJWT({ role: 'owner' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setSubject('owner')
    .setIssuedAt()
    .setExpirationTime(`${days}d`)
    .sign(secretKey())

  return { token, maxAge }
}

/** 会话信息 */
export interface Session {
  /** 到期时间（毫秒时间戳） */
  expiresAt: number
}

/** Secure 标记由部署配置决定，不信任可伪造的请求头；本地 HTTP 开发例外。 */
function isSecureDeployment(req: ApiRequest): boolean {
  const host = req.headers.host ?? ''
  const hostname = Array.isArray(host) ? host[0] : host
  const isLocalhost =
    hostname.startsWith('localhost:') ||
    hostname === 'localhost' ||
    hostname.startsWith('127.0.0.1:') ||
    hostname === '127.0.0.1'

  if (isLocalhost) return false

  // 生产环境恒为 Secure。VERCEL 由平台自动注入；自部署者可用 NODE_ENV。
  return process.env.VERCEL === '1' || process.env.NODE_ENV === 'production'
}

export function setSessionCookie(
  req: ApiRequest,
  res: ApiResponse,
  token: string,
  maxAge: number,
): void {
  const attrs = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ]
  if (isSecureDeployment(req)) attrs.push('Secure')
  res.setHeader('set-cookie', attrs.join('; '))
}

export function clearSessionCookie(res: ApiResponse): void {
  res.setHeader(
    'set-cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  )
}

function readRawCookie(req: ApiRequest, name: string): string | undefined {
  // 优先用运行时注入的 req.cookies；缺失时退回手工解析，保证可移植性
  const injected = req.cookies?.[name]
  if (typeof injected === 'string' && injected !== '') return injected

  const header = req.headers.cookie
  if (typeof header !== 'string') return undefined
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    if (part.slice(0, eq).trim() !== name) continue
    const value = part.slice(eq + 1).trim()
    if (value) return value
  }
  return undefined
}

/** 读取会话 token（不校验） */
export function readSessionToken(req: ApiRequest): string | undefined {
  return readRawCookie(req, SESSION_COOKIE)
}

/**
 * 校验会话 token 并返回到期时间；任何失败一律返回 null，不区分原因。
 */
export async function verifySessionToken(token: string): Promise<Session | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    })
    if (typeof payload.exp !== 'number') return null
    return { expiresAt: payload.exp * 1000 }
  } catch {
    return null
  }
}

/** 会话剩余有效期不足一半时重新签发，避免每次请求续期。 */
async function renewIfStale(req: ApiRequest, res: ApiResponse, session: Session): Promise<void> {
  const ttlMs = sessionTtlDays() * 24 * 60 * 60 * 1000
  const remaining = session.expiresAt - Date.now()
  if (remaining > ttlMs / 2) return

  const { token, maxAge } = await issueSessionToken()
  setSessionCookie(req, res, token, maxAge)
}

/**
 * 读取当前会话。传入 res 时会顺手完成滑动续期。
 *
 * @returns 会话信息；未登录或 token 无效时为 null
 */
export async function readSession(
  req: ApiRequest,
  res?: ApiResponse,
): Promise<Session | null> {
  const token = readSessionToken(req)
  if (!token) return null

  const session = await verifySessionToken(token)
  if (!session) return null

  if (res) await renewIfStale(req, res, session)
  return session
}

/** 是否已登录（只读，不触发续期） */
export async function isAuthenticated(req: ApiRequest): Promise<boolean> {
  return (await readSession(req)) !== null
}

/** 有效会话是单用户权限依据，未登录返回 401；role 与 sub 不用于权限细分。 */
export async function requireSession(req: ApiRequest, res: ApiResponse): Promise<void> {
  const session = await readSession(req, res)
  if (!session) {
    throw new ApiError(401, '需要先输入访问密钥', 'unauthorized')
  }
}
