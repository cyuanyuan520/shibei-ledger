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

/** 智谱开放平台 API Key，仅在 OCR 自动记账接口调用时读取。 */
export function zhipuApiKey(): string {
  return read('ZHIPU_API_KEY')
}

/** 智谱模型名，默认使用免费的 glm-4.7-flash。 */
export function zhipuModel(): string {
  return readOptional('ZHIPU_MODEL') ?? 'glm-4.7-flash'
}

/** 主模型遇到 429/529 拥堵（如 1305）时的自动降级免费模型列表，逗号分隔；置空字符串可关闭降级。 */
export function zhipuFallbackModels(): string[] {
  const raw = process.env.ZHIPU_FALLBACK_MODELS
  if (raw !== undefined) {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return ['glm-4.5-flash']
}

/** 智谱聊天补全接口地址，默认使用官方 OpenAI 兼容端点。 */
export function zhipuApiUrl(): string {
  return readOptional('ZHIPU_API_URL') ?? 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
}

/** GLM-4.7 默认开启思考模式，结构化账单提取默认关闭以降低延迟并确保 JSON 稳定输出。 */
export function zhipuThinking(): 'enabled' | 'disabled' {
  const raw = readOptional('ZHIPU_THINKING')?.toLowerCase()
  return raw === 'enabled' ? 'enabled' : 'disabled'
}
