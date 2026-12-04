/** 智谱开放平台（BigModel）聊天补全客户端，默认优先调用 glm-4.7-flash，拥堵时自动降级到备用免费模型。 */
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

interface ZhipuCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null
      reasoning_content?: string | null
    }
    finish_reason?: string | null
  }>
  error?: {
    code?: string | number
    message?: string
  }
}

const DEFAULT_TIMEOUT_MS = 12_000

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

/** 调用智谱聊天补全接口并返回模型文本内容；主模型拥堵时自动回退备用免费模型。 */
export async function callZhipuJson(options: ZhipuChatOptions): Promise<string> {
  const apiKey = zhipuApiKey()
  const apiUrl = zhipuApiUrl()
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

    // 有备用模型时给主模型留出合理探测窗口，避免主模型卡死吃光整个 Vercel 请求时限。
    const attemptTimeoutMs = hasNext
      ? Math.max(1500, Math.min(remainingMs, Math.floor(totalBudgetMs * 0.55)))
      : remainingMs

    let response: Response
    try {
      response = await fetchFn(apiUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: options.messages,
          temperature: options.temperature ?? 0.1,
          max_tokens: options.maxTokens ?? 1024,
          thinking: { type: thinking },
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(attemptTimeoutMs),
      })
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
      lastError = isTimeout
        ? new ApiError(504, 'AI 账单解析超时，请稍后重试。', 'ai_service_error')
        : new ApiError(502, '无法连接智谱 AI 服务，请稍后重试。', 'ai_service_error')
      if (hasNext) {
        console.warn(`[zhipu] 模型 ${model} 请求异常，尝试降级到备用模型`)
        continue
      }
      throw lastError
    }

    let data: ZhipuCompletionResponse | null = null
    try {
      data = (await response.json()) as ZhipuCompletionResponse
    } catch {
      data = null
    }

    if (!response.ok) {
      const upstreamMsg = data?.error?.message?.trim()
      console.error('[zhipu] 接口返回错误:', model, response.status, data?.error?.code ?? '')
      lastError = new ApiError(
        502,
        upstreamMsg ? `AI 服务返回错误：${upstreamMsg}` : `AI 服务暂时不可用（HTTP ${response.status}）。`,
        'ai_service_error',
      )
      if (hasNext && shouldFallbackStatus(response.status)) {
        continue
      }
      throw lastError
    }

    const message = data?.choices?.[0]?.message
    const content = message?.content?.trim() || ''
    if (!content) {
      lastError = new ApiError(502, 'AI 服务未返回有效账单结果，请重试。', 'ai_service_error')
      if (hasNext) continue
      throw lastError
    }

    return extractJsonText(content)
  }

  throw lastError ?? new ApiError(502, 'AI 服务暂时不可用，请稍后重试。', 'ai_service_error')
}
