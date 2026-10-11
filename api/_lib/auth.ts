/**
 * 访问密钥与会话。
 *
 * 安全模型（用户已确认）：
 *   - 密钥本身不落盘。环境变量里只有 scrypt 哈希，环境变量泄露也无法还原密钥。
 *   - 比对用 timingSafeEqual，避免计时侧信道。
 *   - 通过后签发 HS256 JWT 放进 HttpOnly + Secure + SameSite=Lax Cookie。
 *     前端 JS 读不到它，XSS 也偷不走。
 *   - 数据库凭据只存在于服务端环境变量，永不下发到浏览器。
 *
 * 本模块只负责「校验」——哈希的生成由 `npm run secrets` 完成。
 * 两者的唯一契约是下面这个自描述格式，参数写在字符串里，
 * 所以校验端永远不需要知道生成端用的是哪组参数，也就不可能产生参数漂移。
 */
import { scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { accessKeyHash, sessionSecret, sessionTtlDays } from './env.ts'
import { ApiError, type ApiRequest, type ApiResponse } from './http.ts'

/**
 * scrypt 的 Promise 包装。
 * 不用 util.promisify：它的类型签名只保留三参数重载，会把 scrypt 的
 * options（N / r / p）丢掉，而那几个参数正是这个实现的可配置点。
 */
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

/**
 * APP_ACCESS_KEY_HASH 的格式。
 *
 * 为什么用 `:` 而不是 PHC 惯例的 `$`：
 * 这个值要经过 shell export、.env + dotenv、Docker --env-file、Vercel 面板、
 * k8s Secret……其中 dotenv 家族会把 `$VAR` 当成变量展开。用 `$` 分隔时，
 * `scrypt$16384$8$1$<salt>$<hash>` 会被展开成 `scrypt$16384$8$1` ——
 * 一百多字符的哈希静默剩下十几字符，而报错只会说「格式不正确」。
 * `:` 在上述所有机制里都是字面量，这个格式永远不会被谁吃掉。
 */
const KEY_HASH_FORMAT = 'scrypt:N:r:p:<salt-base64url>:<hash-base64url>'

/**
 * 允许 scrypt 占用的内存上限（字节）。
 *
 * 用途是**拒绝**，不是迁就：128·N·r 就是 scrypt 的实际内存开销。
 * 如果放开这个上限，一个损坏的配置（例如 N=2^20、r=64）会让每次登录尝试
 * 都去申请 8.6GB 内存 —— 那不是「配置错误」，而是一个未认证的拒绝服务入口。
 * 生成端写死 16384/8/1（=16MiB），所以 128MiB 的额度绰绰有余。
 */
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
    `APP_ACCESS_KEY_HASH 格式不正确，应为 ${KEY_HASH_FORMAT}。请运行 npm run secrets 重新生成。`,
    'bad_key_hash',
  )
}

/**
 * 解析存储的哈希。
 * 顺带做参数合法性校验：损坏的配置应该得到一句可读的报错，
 * 而不是一次内存耗尽或一个语焉不详的崩溃。
 */
function parseStoredHash(stored: string): StoredHash {
  // 专门认一下这个坑。它太容易发生（任何一个 dotenv 系工具都会触发），
  // 而且症状是「哈希莫名变短」，不特别说明的话根本查不出来。
  if (stored.includes('$')) {
    throw new ApiError(
      500,
      'APP_ACCESS_KEY_HASH 里出现了 $，它通常是被 dotenv 这类工具当作变量展开了' +
        '（例如 scrypt$16384$8$1$… 会被截成 scrypt$16384$8$1）。' +
        '请改用不含 $ 的格式：运行 npm run secrets 重新生成。',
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

/**
 * 校验提交的密钥。
 * 用与存储值相同的 salt 与参数重新派生，再常量时间比较。
 *
 * 归一化用 NFKC：中文输入法下很容易打出全角字符，
 * 归一化能避免「看起来一模一样却登不进去」这种最恼人的失败。
 */
export async function verifyAccessKey(candidate: string): Promise<boolean> {
  const stored = parseStoredHash(accessKeyHash())

  let derived: Buffer
  try {
    derived = await scrypt(candidate.normalize('NFKC'), stored.salt, stored.hash.length, {
      N: stored.N,
      r: stored.r,
      p: stored.p,
      maxmem: SCRYPT_MEMORY_BUDGET,
    })
  } catch {
    throw new ApiError(
      500,
      '访问密钥校验失败：APP_ACCESS_KEY_HASH 的参数无法执行，请运行 npm run secrets 重新生成。',
      'bad_key_hash',
    )
  }

  // 两侧长度由 keylen 参数构造保证相等，这里只是防御性的形状检查。
  // 它不是计时侧信道：提前返回与否都会先花掉 scrypt 的计算时间。
  if (derived.length !== stored.hash.length) return false
  return timingSafeEqual(derived, stored.hash)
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

/**
 * 是否应带上 Secure 标记。
 *
 * 由**部署信号**决定，而不是由请求头决定：
 * 请求头（x-forwarded-proto）可以被中间层伪造或透传，若据此降级，
 * 攻击者可用 `X-Forwarded-Proto: http` 诱导签发一个不带 Secure 的 Cookie。
 * 反过来，本地 http 开发必须降级 —— 否则浏览器直接丢弃这个 Cookie，没法联调。
 */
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

/**
 * 滑动续期。
 *
 * 为什么必须有：浏览器把 Cookie 有效期硬夹在 400 天（Chrome 104+ 起），
 * 所以「长期记住」不可能靠把 TTL 调大来实现 —— 那样只是一个无效旋钮。
 * 真正的做法是：只要用户还在用，就在剩余寿命过半时用同一份声明重新签发，
 * 把 400 天的窗口往前推。用户于是永远不会被要求重新输入，除非真的半年没打开过。
 *
 * 只在剩余寿命不足一半时重签，避免每个请求都做一次签名运算。
 */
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

/**
 * 受保护接口的守卫。未登录抛 401，由 route() 的错误边界转成 JSON。
 * 用 401 而不是 403：前端据此判断「该让用户输密钥了」。
 *
 * 注意 token 里的 role/sub 只是装饰：本项目是单用户模型，
 * 唯一的权限判断就是「有没有有效会话」。不要拿它做更细的权限控制。
 */
export async function requireSession(req: ApiRequest, res: ApiResponse): Promise<void> {
  const session = await readSession(req, res)
  if (!session) {
    throw new ApiError(401, '需要先输入访问密钥', 'unauthorized')
  }
}
