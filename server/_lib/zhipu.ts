/** 智谱开放平台（BigModel）聊天补全客户端，默认调用 glm-4.7-flash。 */
import { zhipuApiKey, zhipuApiUrl, zhipuModel, zhipuThinking } from './env.ts'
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

/** 调用智谱聊天补全接口并返回模型文本内容。 */
export async function callZhipuJson(options: ZhipuChatOptions): Promise<string> {
  const apiKey = zhipuApiKey()
  const apiUrl = zhipuApiUrl()
  const model = zhipuModel()
  const thinking = zhipuThinking()
  const fetchFn = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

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
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ApiError(504, 'AI 账单解析超时，请稍后重试。', 'ai_service_error')
    }
    throw new ApiError(502, '无法连接智谱 AI 服务，请稍后重试。', 'ai_service_error')
  }

  let data: ZhipuCompletionResponse | null = null
  try {
    data = (await response.json()) as ZhipuCompletionResponse
  } catch {
    data = null
  }

  if (!response.ok) {
    const upstreamMsg = data?.error?.message?.trim()
    console.error('[zhipu] 接口返回错误:', response.status, data?.error?.code ?? '')
    throw new ApiError(
      502,
      upstreamMsg ? `AI 服务返回错误：${upstreamMsg}` : `AI 服务暂时不可用（HTTP ${response.status}）。`,
      'ai_service_error',
    )
  }

  const message = data?.choices?.[0]?.message
  const content = message?.content?.trim() || ''
  if (!content) {
    throw new ApiError(502, 'AI 服务未返回有效账单结果，请重试。', 'ai_service_error')
  }

  return extractJsonText(content)
}
