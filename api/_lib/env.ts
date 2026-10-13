/** 延迟读取服务端配置，使缺失变量可通过接口报告。 */
import { ApiError } from './http.ts'

function read(name: string): string {
  const value = process.env[name]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ApiError(
      500,
      `缺少环境变量 ${name}。请参考 .env.example 完成配置。`,
      'missing_env',
    )
  }
  return value.trim()
}

/** Neon 连接串（必须使用 pooler 主机名） */
export function databaseUrl(): string {
  return read('DATABASE_URL')
}

/** 访问密钥的 scrypt 哈希，由 npm run secrets 生成 */
export function accessKeyHash(): string {
  return read('APP_ACCESS_KEY_HASH')
}

/** 会话签名密钥，必须与访问密钥不同 */
export function sessionSecret(): string {
  const secret = read('SESSION_SECRET')
  if (secret.length < 32) {
    throw new ApiError(
      500,
      'SESSION_SECRET 过短，请用 `npm run secrets` 生成一个随机值。',
      'weak_session_secret',
    )
  }
  return secret
}

/** 会话有效期最多 400 天，长期登录由滑动续期实现。 */
export function sessionTtlDays(): number {
  const raw = process.env.SESSION_TTL_DAYS
  if (!raw) return 400
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 400) return 400
  return parsed
}
