/** 延迟读取服务端配置，使缺失变量可通过接口报告。 */
import { ApiError } from './http.ts'

/** 访问密钥长度范围，与登录请求体上限保持一致。 */
const MIN_ACCESS_KEY_LENGTH = 16
const MAX_ACCESS_KEY_LENGTH = 512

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

/** 可选配置：未设置时返回 null，由调用方决定默认行为。 */
function readOptional(name: string): string | null {
  const value = process.env[name]
  if (typeof value !== 'string' || value.trim() === '') return null
  return value.trim()
}

/** Neon 连接串（必须使用 pooler 主机名） */
export function databaseUrl(): string {
  return read('DATABASE_URL')
}

/** 访问密钥明文，直接填写强密码；仅服务端读取，不进入客户端构建。 */
export function accessKey(): string | null {
  const value = readOptional('APP_ACCESS_KEY')
  if (value === null) return null

  if (value.length < MIN_ACCESS_KEY_LENGTH) {
    throw new ApiError(
      500,
      `APP_ACCESS_KEY 过短，至少 ${MIN_ACCESS_KEY_LENGTH} 位，建议使用随机强密码。`,
      'weak_access_key',
    )
  }
  // 登录请求体上限为 512，更长的配置永远无法匹配。
  if (value.length > MAX_ACCESS_KEY_LENGTH) {
    throw new ApiError(
      500,
      `APP_ACCESS_KEY 过长，最多 ${MAX_ACCESS_KEY_LENGTH} 位。`,
      'bad_access_key',
    )
  }
  return value
}

/**
 * 定时任务密钥，与访问密钥相互独立：Vercel Cron 只会把同名变量
 * 放进 Authorization: Bearer，所以名字固定，值由自己定。
 */
export function cronSecret(): string | null {
  const value = readOptional('CRON_SECRET')
  if (value === null) return null

  if (value.length < MIN_ACCESS_KEY_LENGTH) {
    throw new ApiError(
      500,
      `CRON_SECRET 过短，至少 ${MIN_ACCESS_KEY_LENGTH} 位，建议使用随机字符串。`,
      'weak_cron_secret',
    )
  }
  return value
}


/*
 * 会话 Cookie 由 SESSION_SECRET 签名，泄漏它等于可以伪造登录状态。
 * 与访问密钥不同，更换它只是让所有设备重新登录。
 */
/** 会话签名密钥，必须与访问密钥不同 */
export function sessionSecret(): string {
  const secret = read('SESSION_SECRET')
  if (secret.length < 32) {
    throw new ApiError(
      500,
      'SESSION_SECRET 过短，至少 32 位，建议使用随机字符串。',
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

const DEFAULT_AI_API_URL = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
const DEFAULT_AI_MODEL = 'glm-4.7-flash'

function readFirstOptional(names: readonly string[]): string | null {
  for (const name of names) {
    const value = readOptional(name)
    if (value !== null) return value
  }
  return null
}

/** AI API Key：优先读 AI_API_KEY，兼容 ZHIPU_API_KEY；仅在调用 OCR 接口时校验。 */
export function zhipuApiKey(): string {
  const value = readFirstOptional(['AI_API_KEY', 'ZHIPU_API_KEY'])
  if (value === null) {
    throw new ApiError(
      500,
      '缺少环境变量 AI_API_KEY（或 ZHIPU_API_KEY）。请参考 .env.example 完成配置。',
      'missing_env',
    )
  }
  return value
}

/** AI 模型名：优先读 AI_MODEL，兼容 ZHIPU_MODEL，默认 glm-4.7-flash。 */
export function zhipuModel(): string {
  return readFirstOptional(['AI_MODEL', 'ZHIPU_MODEL']) ?? DEFAULT_AI_MODEL
}

/**
 * AI 接口完整地址：优先读 AI_API_URL，兼容 ZHIPU_API_URL。
 * 必须填写完整请求 URL（不做路径自动补全），例如 https://open.bigmodel.cn/api/paas/v4/chat/completions。
 */
export function zhipuApiUrl(): string {
  return readFirstOptional(['AI_API_URL', 'ZHIPU_API_URL']) ?? DEFAULT_AI_API_URL
}

/**
 * 备用模型列表：优先读 AI_FALLBACK_MODELS，兼容 ZHIPU_FALLBACK_MODELS（逗号分隔；置空字符串关闭）。
 * 仅当未显式配置且当前是智谱默认 glm-4.7-flash 时，默认回退到免费模型 glm-4.5-flash。
 */
export function zhipuFallbackModels(): string[] {
  const raw = process.env.AI_FALLBACK_MODELS ?? process.env.ZHIPU_FALLBACK_MODELS
  if (raw !== undefined) {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  }
  const url = zhipuApiUrl()
  if (zhipuModel() === DEFAULT_AI_MODEL && /bigmodel\.cn/i.test(url)) {
    return ['glm-4.5-flash']
  }
  return []
}

/**
 * 思考模式开关：优先读 AI_THINKING，兼容 ZHIPU_THINKING。
 * 未显式配置时返回 null，由客户端按模型能力决定是否携带 thinking 参数。
 */
export function zhipuThinking(): 'enabled' | 'disabled' | null {
  const raw = readFirstOptional(['AI_THINKING', 'ZHIPU_THINKING'])?.toLowerCase()
  if (raw === 'enabled' || raw === 'disabled') return raw
  return null
}
