/** 访问密钥默认按明文配置校验，兼容旧版 scrypt 哈希；会话由 HttpOnly 签名 Cookie 保存。 */
import {
  createHash,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { accessKey, accessKeyHash, sessionSecret, sessionTtlDays } from './env.ts'
import { ApiError, type ApiRequest, type ApiResponse } from './http.ts'

/** 包装 scrypt 异步调用，保留 N、r、p 参数类型。 */
function scrypt(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err)
      else resolve(derivedKey)
    })
  })
}

/** Cookie 名。带前缀，便于与自部署者同域部署的其它应用区分。 */
export const SESSION_COOKIE = 'sb_session'

/** 旧哈希使用冒号分隔，避免 dotenv 展开美元符号造成截断。 */
const KEY_HASH_FORMAT = 'scrypt:N:r:p:<salt-base64url>:<hash-base64url>'

/** 限制 scrypt 内存开销，拒绝可能导致内存耗尽的配置。 */
const SCRYPT_MEMORY_BUDGET = 128 * 1024 * 1024

const JWT_ISSUER = 'shibei-ledger'
const JWT_AUDIENCE = 'shibei-owner'

interface StoredHash {
  N: number
  r: number
  p: number
  salt: Buffer
  hash: Buffer
}

function badHashFormat(): ApiError {
  return new ApiError(
    500,
    `APP_ACCESS_KEY_HASH 格式不正确，应为 ${KEY_HASH_FORMAT}。` +
      '该变量仅用于旧部署升级，新部署请改用 APP_ACCESS_KEY。',
    'bad_key_hash',
  )
}

/** 解析哈希并校验参数范围。 */
function parseStoredHash(stored: string): StoredHash {
  // 兼容识别被环境变量展开损坏的旧哈希格式。
  if (stored.includes('$')) {
    throw new ApiError(
      500,
      'APP_ACCESS_KEY_HASH 里出现了 $，它通常是被 dotenv 这类工具当作变量展开了' +
        '（例如 scrypt$16384$8$1$… 会被截成 scrypt$16384$8$1）。' +
        '请改用不含 $ 的格式重新生成，或直接改用 APP_ACCESS_KEY 填写明文密钥。',
      'bad_key_hash',
    )
  }

  const parts = stored.split(':')
  if (parts.length !== 6 || parts[0] !== 'scrypt') throw badHashFormat()

  const [, nRaw, rRaw, pRaw, saltRaw, hashRaw] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ]
  const N = Number.parseInt(nRaw, 10)
  const r = Number.parseInt(rRaw, 10)
  const p = Number.parseInt(pRaw, 10)

  // N 必须是 2 的幂（scrypt 的硬性要求）
  if (!Number.isInteger(N) || N < 2 || (N & (N - 1)) !== 0) throw badHashFormat()
  if (!Number.isInteger(r) || r < 1) throw badHashFormat()
  if (!Number.isInteger(p) || p < 1) throw badHashFormat()

  // 用内存预算拒绝，而不是抬高 maxmem 去迁就
  if (128 * N * r > SCRYPT_MEMORY_BUDGET) throw badHashFormat()
  if (p > 4) throw badHashFormat()

  const salt = Buffer.from(saltRaw, 'base64url')
  const hash = Buffer.from(hashRaw, 'base64url')
  if (salt.length < 8 || hash.length < 16) throw badHashFormat()

  return { N, r, p, salt, hash }
}

/** 先做固定长度摘要，再常量时间比较，长度不泄漏也不需要等长配置。 */
function digest(value: string): Buffer {
  return createHash('sha256').update(value.normalize('NFKC'), 'utf8').digest()
}

/**
 * 校验访问密钥。
 *
 * 明文配置优先：只要设置了 APP_ACCESS_KEY，旧哈希就不再参与判定，
 * 避免误留着旧配置导致旧口令依然可用。
 */
export async function verifyAccessKey(candidate: string): Promise<boolean> {
  const plain = accessKey()
  if (plain !== null) {
    return timingSafeEqual(digest(candidate), digest(plain))
  }

  const stored = accessKeyHash()
  if (stored === null) {
    throw new ApiError(
      500,
      '缺少环境变量 APP_ACCESS_KEY。请参考 .env.example 完成配置。',
      'missing_env',
    )
  }
  return verifyHashedKey(candidate, stored)
}

/** 旧版 scrypt 哈希校验：按存储参数派生后常量时间比较。 */
async function verifyHashedKey(candidate: string, stored: string): Promise<boolean> {
  const parsed = parseStoredHash(stored)

  let derived: Buffer
  try {
    derived = await scrypt(candidate.normalize('NFKC'), parsed.salt, parsed.hash.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: SCRYPT_MEMORY_BUDGET,
    })
  } catch {
    throw new ApiError(
      500,
      '访问密钥校验失败：APP_ACCESS_KEY_HASH 的参数无法执行，请重新生成该变量。',
      'bad_key_hash',
    )
  }

  if (derived.length !== parsed.hash.length) return false
  return timingSafeEqual(derived, parsed.hash)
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
