/** AI 账单解析客户端：支持通过环境变量配置任意 OpenAI 兼容端点或 Anthropic 兼容端点。 */
import { zhipuApiKey, zhipuApiUrl, zhipuFallbackModels, zhipuModel, zhipuThinking } from './env.ts'
import { ApiError } from './http.ts'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ZhipuChatOptions {
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export interface ResolvedAiEndpoint {
  protocol: 'openai' | 'anthropic'
  url: string
}

interface OpenAiCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null
      reasoning_content?: string | null
    }
  }>
  error?: {
    code?: string | number
    message?: string
  }
}

interface AnthropicMessageResponse {
  content?: Array<{
    type?: string
    text?: string
  }>
  error?: {
    type?: string
    code?: string | number
    message?: string
  }
}

const DEFAULT_TIMEOUT_MS = 12_000
const ANTHROPIC_VERSION = '2023-06-01'

/**
 * 校验并按原样使用环境变量中的完整接口地址，不做路径自动补全：
 * - 路径含 /anthropic 或以 /messages 结尾 → Anthropic Messages 协议
 * - 其余 → OpenAI Chat Completions 协议
 */
export function resolveAiEndpoint(rawUrl: string): ResolvedAiEndpoint {
  const url = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new ApiError(500, 'AI_API_URL 必须是完整的 http(s) 接口地址。', 'missing_env')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiError(500, 'AI_API_URL 必须是完整的 http(s) 接口地址。', 'missing_env')
  }

  const pathname = parsed.pathname.replace(/\/+$/, '')
  if (/\/messages$/i.test(pathname) || /\/anthropic(?:\/|$)/i.test(pathname)) {
    return { protocol: 'anthropic', url }
  }
  return { protocol: 'openai', url }
}

/** 仅在明确配置或目标为 GLM 4.5+/5/Z1 推理模型时附带 thinking 字段，避免其他兼容接口报未知参数。 */
function resolveThinkingType(
  model: string,
  configured: 'enabled' | 'disabled' | null,
): 'enabled' | 'disabled' | null {
  if (configured !== null) return configured
  if (/^glm-(?:4\.[5-9]|5|z1)/i.test(model)) return 'disabled'
  return null
}

/** 429/529（拥堵/限流）或 5xx 临时故障允许自动切换到备用模型。 */
function shouldFallbackStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504 || status === 529
}

function modelCandidates(): string[] {
  const primary = zhipuModel()
  const fallbacks = zhipuFallbackModels()
  return [...new Set([primary, ...fallbacks])]
}

/** 从模型输出中剥离 <think> 标签和 Markdown 代码块，提取最外层 JSON 文本。 */
export function extractJsonText(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = (fenced ? fenced[1]! : withoutThink).trim()

  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start >= 0 && end > start) {
    return candidate.slice(start, end + 1)
  }
  return candidate
}

function buildRequestInit(
  endpoint: ResolvedAiEndpoint,
  apiKey: string,
  model: string,
  thinking: 'enabled' | 'disabled' | null,
  options: ZhipuChatOptions,
  timeoutMs: number,
): RequestInit {
  if (endpoint.protocol === 'anthropic') {
    const system = options.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n')
    const messages = options.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }))

    const payload: Record<string, unknown> = {
      model,
      max_tokens: options.maxTokens ?? 1024,
      temperature: options.temperature ?? 0.1,
      messages,
    }
    if (system) payload.system = system

    return {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    }
  }

  const payload: Record<string, unknown> = {
    model,
    messages: options.messages,
    temperature: options.temperature ?? 0.1,
    max_tokens: options.maxTokens ?? 1024,
    response_format: { type: 'json_object' },
  }
  const thinkingType = resolveThinkingType(model, thinking)
  if (thinkingType !== null) {
    payload.thinking = { type: thinkingType }
  }

  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  }
}

function extractResponseContent(endpoint: ResolvedAiEndpoint, data: unknown): string {
  if (!data || typeof data !== 'object') return ''
  if (endpoint.protocol === 'anthropic') {
    const blocks = (data as AnthropicMessageResponse).content ?? []
    return blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text!)
      .join('\n')
      .trim()
  }
  return (data as OpenAiCompletionResponse).choices?.[0]?.message?.content?.trim() ?? ''
}

function extractUpstreamError(data: unknown): { code?: string | number; message?: string } {
  if (!data || typeof data !== 'object') return {}
  const err = (data as { error?: { code?: string | number; type?: string; message?: string } }).error
  return {
    code: err?.code ?? err?.type,
    message: err?.message?.trim(),
  }
}

/** 调用 AI 接口并返回 JSON 文本；主模型遇到 429/529/5xx 拥堵时按配置自动降级。 */
export async function callZhipuJson(options: ZhipuChatOptions): Promise<string> {
  const apiKey = zhipuApiKey()
  const endpoint = resolveAiEndpoint(zhipuApiUrl())
  const models = modelCandidates()
  const thinking = zhipuThinking()
  const fetchFn = options.fetchImpl ?? fetch
  const totalBudgetMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const deadline = Date.now() + totalBudgetMs

  let lastError: ApiError | null = null

  for (let index = 0; index < models.length; index += 1) {
    const model = models[index]!
    const hasNext = index < models.length - 1
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 300) {
      throw lastError ?? new ApiError(504, 'AI 账单解析超时，请稍后重试。', 'ai_service_error')
    }

    const attemptTimeoutMs = hasNext
      ? Math.max(1500, Math.min(remainingMs, Math.floor(totalBudgetMs * 0.55)))
      : remainingMs

    let response: Response
    try {
      response = await fetchFn(
        endpoint.url,
        buildRequestInit(endpoint, apiKey, model, thinking, options, attemptTimeoutMs),
      )
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
      lastError = isTimeout
        ? new ApiError(504, 'AI 账单解析超时，请稍后重试。', 'ai_service_error')
        : new ApiError(502, '无法连接 AI 服务，请稍后重试。', 'ai_service_error')
      if (hasNext) {
        console.warn(`[ai] 模型 ${model} 请求异常，尝试降级到备用模型`)
        continue
      }
      throw lastError
    }

    let data: unknown = null
    try {
      data = await response.json()
    } catch {
      data = null
    }

    if (!response.ok) {
      const upstream = extractUpstreamError(data)
      console.error('[ai] 接口返回错误:', model, response.status, upstream.code ?? '')
      lastError = new ApiError(
        502,
        upstream.message ? `AI 服务返回错误：${upstream.message}` : `AI 服务暂时不可用（HTTP ${response.status}）。`,
        'ai_service_error',
      )
      if (hasNext && shouldFallbackStatus(response.status)) {
        continue
      }
      throw lastError
    }

    const content = extractResponseContent(endpoint, data)
    if (!content) {
      lastError = new ApiError(502, 'AI 服务未返回有效账单结果，请重试。', 'ai_service_error')
      if (hasNext) continue
      throw lastError
    }

    return extractJsonText(content)
  }

  throw lastError ?? new ApiError(502, 'AI 服务暂时不可用，请稍后重试。', 'ai_service_error')
}
