/** 基于标准 Node HTTP 的请求、响应与校验工具，不依赖平台专有方法。 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ZodType } from 'zod'

/** 与 Vercel 注入的字段保持同一形状 */
export interface ApiRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>
  body?: unknown
  cookies?: Record<string, string | undefined>
  /** 动态路由参数。与 query 分开保存，避免 ?id= 劫持路径里的 id。 */
  params?: Record<string, string | undefined>
}

export type ApiResponse = ServerResponse

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type Handler = (req: ApiRequest, res: ApiResponse) => Promise<void> | void

/** 可预期的业务错误：消息会原样返回给客户端 */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, message: string, code = 'error') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function json(res: ApiResponse, status: number, payload: unknown): void {
  if (res.headersSent || res.writableEnded) return
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store, max-age=0')
  res.setHeader('content-length', Buffer.byteLength(body))
  res.end(body)
}

/** 路径参数与查询参数分开读取，防止查询串覆盖资源 ID。 */
export function queryParam(
  req: {
    params?: Record<string, string | undefined>
    query?: Record<string, string | string[] | undefined>
  },
  key: string,
): string | undefined {
  const fromParams = req.params?.[key]
  if (typeof fromParams === 'string' && fromParams !== '') return fromParams

  // 兼容运行时未注入 params 的情况（例如直接调处理函数的测试）
  const raw = req.query?.[key]
  if (raw === undefined) return undefined
  return Array.isArray(raw) ? raw[0] : raw
}

/** 读取单值查询参数；数组形式取第一个 */
export function queryValue(req: ApiRequest, key: string): string | undefined {
  const raw = req.query?.[key]
  if (raw === undefined) return undefined
  return Array.isArray(raw) ? raw[0] : raw
}

/** 读取并校验请求体；失败抛 400，且只暴露安全的字段路径信息 */
export function parseBody<T>(req: ApiRequest, schema: ZodType<T>): T {
  return validate(schema, req.body ?? {}, '请求体')
}

/** 查询校验忽略未知字段，兼容运行时附加的路由参数。 */
export function parseQuery<T>(req: ApiRequest, schema: ZodType<T>): T {
  return validate(schema, req.query ?? {}, '查询参数')
}

/** 将参数校验失败转换为 400，避免作为未预期错误返回 500。 */
function validate<T>(schema: ZodType<T>, input: unknown, label: string): T {
  const result = schema.safeParse(input)
  if (result.success) return result.data

  const issue = result.error.issues[0]
  const where = issue?.path.length ? issue.path.join('.') : label
  throw new ApiError(400, `${where}: ${issue?.message ?? '参数不合法'}`, 'invalid_input')
}

/** 无 Origin 时放行；存在时须能解析且与 Host 一致，不比较协议。 */
export function assertSameOrigin(req: ApiRequest): void {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '') return

  const hostHeader = req.headers['x-forwarded-host'] ?? req.headers.host
  if (hostHeader === undefined || hostHeader === '') return

  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader
  if (typeof host !== 'string' || host.trim() === '') {
    // 头存在但形状不可用 —— 不当成「不存在」处理
    throw new ApiError(403, '请求来源无法判定', 'bad_origin')
  }

  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    throw new ApiError(403, '请求来源不合法', 'bad_origin')
  }

  if (originHost !== host.trim()) {
    throw new ApiError(403, '请求来源不合法', 'bad_origin')
  }
}
