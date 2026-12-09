/** 基于 Vercel AI SDK 的统一大模型调用层，支持 OpenAI Compatible、OpenAI 与 Anthropic 三种协议。 */
import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { APICallError, generateText } from 'ai'
import type { AiProtocol } from '../../shared/domain.ts'
import { ApiError } from './http.ts'

export interface AiChannelConfig {
  protocol: AiProtocol
  baseUrl: string
  apiKey: string
  model: string
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface AiJsonCallOptions {
  channel: AiChannelConfig
  messages: ChatMessage[]
  temperature?: number
  maxOutputTokens?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

const DEFAULT_TIMEOUT_MS = 12_000

/** 校验并规范化接口 Base URL（仅允许 http/https，移除末尾斜杠）。 */
export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new ApiError(400, 'Base URL 必须是合法的 http(s) 地址。', 'invalid_input')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiError(400, 'Base URL 必须是合法的 http(s) 地址。', 'invalid_input')
  }
  return trimmed.replace(/\/+$/, '')
}

/** 脱敏展示 API Key，避免在接口响应中回传明文。 */
export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim()
  if (trimmed.length <= 8) return '••••'
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`
}

/** 按协议创建对应的 Vercel AI SDK 语言模型实例。 */
export function createAiLanguageModel(
  channel: AiChannelConfig,
  fetchImpl?: typeof fetch,
) {
  const baseURL = normalizeBaseUrl(channel.baseUrl)
  const apiKey = channel.apiKey.trim()
  const model = channel.model.trim()

  switch (channel.protocol) {
    case 'openai-compatible': {
      const provider = createOpenAICompatible({
        name: 'openai-compatible',
        baseURL,
        apiKey,
        fetch: fetchImpl,
      })
      return provider.chatModel(model)
    }
    case 'openai': {
      const provider = createOpenAI({
        baseURL,
        apiKey,
        fetch: fetchImpl,
      })
      return provider(model)
    }
    case 'anthropic': {
      const provider = createAnthropic({
        baseURL,
        apiKey,
        fetch: fetchImpl,
      })
      return provider(model)
    }
  }
}

/** 从模型输出中剥离 <think> 标签和 Markdown 代码块，提取最外层 JSON 文本。 */
export function extractJsonText(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = (fenced ? fenced[1]! : withoutThink).trim()

  const firstBrace = candidate.indexOf('{')
  const lastBrace = candidate.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1)
  }
  return candidate
}

function sanitizeErrorText(text: string, apiKey: string): string {
  const secret = apiKey.trim()
  const cleaned = secret.length >= 6 ? text.replaceAll(secret, '[REDACTED]') : text
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, 220)
}

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true
  if (err.cause instanceof Error && (err.cause.name === 'TimeoutError' || err.cause.name === 'AbortError')) {
    return true
  }
  return /timed?\s*out|aborted/i.test(err.message)
}

function formatAiError(err: unknown, apiKey: string): ApiError {
  if (err instanceof ApiError) return err
  if (isTimeoutError(err)) {
    return new ApiError(504, 'AI 账单解析超时，请稍后重试。', 'ai_service_error')
  }
  if (APICallError.isInstance(err)) {
    const status = err.statusCode ? `HTTP ${err.statusCode}` : '调用异常'
    const detail = sanitizeErrorText(err.message || err.responseBody || '服务返回异常', apiKey)
    return new ApiError(502, `AI 接口返回错误（${status}）：${detail}`, 'ai_service_error')
  }
  const detail = err instanceof Error ? sanitizeErrorText(err.message, apiKey) : '网络异常'
  return new ApiError(502, `连接 AI 服务失败：${detail}`, 'ai_service_error')
}

/** 调用指定 AI 渠道并提取模型返回的 JSON 文本。 */
export async function callAiJson(options: AiJsonCallOptions): Promise<string> {
  const { channel, messages, temperature = 0.1, maxOutputTokens = 1024, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl } = options

  const model = createAiLanguageModel(channel, fetchImpl)
  const systemParts = messages.filter((m) => m.role === 'system').map((m) => m.content)
  const conversation = messages
    .filter((m): m is { role: 'user' | 'assistant'; content: string } => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }))

  try {
    const result = await generateText({
      model,
      system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
      messages: conversation,
      temperature,
      maxOutputTokens,
      reasoning: 'none',
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(timeoutMs),
    })

    const content = result.text.trim()
    if (!content) {
      throw new ApiError(502, 'AI 服务返回了空内容，请检查模型配置后重试。', 'ai_service_error')
    }
    return extractJsonText(content)
  } catch (err) {
    throw formatAiError(err, channel.apiKey)
  }
}
