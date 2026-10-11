/**
 * HTTP 原语：请求/响应契约、JSON 输出、请求体校验、错误类型。
 *
 * 刻意的取舍：只依赖标准 Node `http` 能力，不使用 Vercel 的 `res.json()` /
 * `res.status()` 等专有 helper。好处是本地 Vite 开发运行时与线上 Serverless
 * 运行时行为完全一致，且这套处理函数可以原样挂到任何 Node 宿主上 ——
 * 这正是「个人自部署」需要的可移植性。
 *
 * 本文件刻意**不**引用 auth.ts：路由装配（需要同时用到鉴权）在 route.ts 里，
 * 于是依赖方向是单向的 http → auth → route，不会出现循环引用。
 */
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

/**
 * 读取动态路由参数。
 *
 * 与 req.query 分开：查询串里也能写 `?id=`，如果两者共用一个袋子，
 * `DELETE /api/transactions/<真实id>?id=<另一个id>` 会删掉 URL 里的那一条 ——
 * 而且 Vercel 与本地运行时的合并优先级并不一致，属于典型的「本地过、线上挂」。
 */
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

/**
 * 读取并校验查询参数。
 *
 * 注意 req.query 里在本地运行时也可能出现动态路由参数（dev-api 为兼容已同时注入两者），
 * 所以 schema 不能写成 strict。默认的非 strict 对象会忽略未知字段，正是这里需要的。
 */
export function parseQuery<T>(req: ApiRequest, schema: ZodType<T>): T {
  return validate(schema, req.query ?? {}, '查询参数')
}

/**
 * 共用的校验入口。
 *
 * 存在的理由很具体：直接写 `schema.parse(x)` 时，ZodError 不是 ApiError，
 * 会被 route() 的错误边界当成「未预期异常」而返回 500 —— 参数写错本该是 400。
 * 一个只在运行时才暴露的状态码错误，值得用一个函数彻底堵住。
 */
function validate<T>(schema: ZodType<T>, input: unknown, label: string): T {
  const result = schema.safeParse(input)
  if (result.success) return result.data

  const issue = result.error.issues[0]
  const where = issue?.path.length ? issue.path.join('.') : label
  throw new ApiError(400, `${where}: ${issue?.message ?? '参数不合法'}`, 'invalid_input')
}

/**
 * 跨站请求防护。
 *
 * 语义刻意区分「头不存在」与「头存在但不可用」：
 *   - 头不存在 → 放行。浏览器对跨站非 GET 必定带 Origin；无 Origin 意味着
 *     请求来自非浏览器客户端，而 CSRF 的前提是「借用浏览器自动携带的凭据」，
 *     这类客户端没有凭据可借。curl 等工具也需要这条通道。
 *   - 头存在却无法解析、或与 Host 不一致 → 403。**不 fail-open**：
 *     形状异常的头应当被当作可疑，而不是当作不存在。
 *
 * 已知取舍：只比对 host，不比对 scheme。http 与 https 的同名主机视为同源。
 * 对本项目无影响（同源校验只是 SameSite=Lax 之外的第二道防线）。
 */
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
