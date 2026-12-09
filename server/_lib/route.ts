/** 路由统一方法分发与错误处理，默认启用会话及同源校验。 */
import { isCheckViolation, isReferenceViolation, isUniqueViolation, pgErrorCode } from './db.ts'
import { requireSession } from './auth.ts'
import {
  ApiError,
  assertSameOrigin,
  json,
  type ApiResponse,
  type Handler,
  type HttpMethod,
} from './http.ts'

// 让接口文件只需 import 一次
export {
  ApiError,
  assertSameOrigin,
  json,
  parseBody,
  parseQuery,
  queryParam,
  queryValue,
} from './http.ts'
export type { ApiRequest, ApiResponse, Handler, HttpMethod } from './http.ts'

export interface RouteOptions {
  /** 是否要求有效会话。默认 true。 */
  auth?: boolean
  /** 是否做同源校验。默认 true。 */
  sameOrigin?: boolean
  /** 为需要直接显示结果的客户端生成错误摘要。 */
  errorSummary?: (message: string) => string
}

export function route(
  handlers: Partial<Record<HttpMethod, Handler>>,
  options: RouteOptions = {},
): Handler {
  const { auth = true, sameOrigin = true, errorSummary } = options

  function sendError(res: ApiResponse, { status, message, code }: RouteError): void {
    const body = { error: message, code }
    json(res, status, errorSummary ? { ...body, summary: errorSummary(message) } : body)
  }

  return async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase() as HttpMethod
    const handler = handlers[method]

    try {
      if (!handler) {
        res.setHeader('allow', Object.keys(handlers).join(', '))
        sendError(res, { status: 405, message: '不支持的请求方法', code: 'method_not_allowed' })
        return
      }

      if (sameOrigin) assertSameOrigin(req)
      if (auth) await requireSession(req, res)

      await handler(req, res)
    } catch (err) {
      // 已发送部分响应时只能结束连接。
      if (res.headersSent) {
        if (!res.writableEnded) res.end()
        return
      }

      if (err instanceof ApiError) {
        sendError(res, err)
        return
      }

      // 数据库约束错误统一转换为业务响应。
      const mapped = mapDatabaseError(err, method)
      if (mapped) {
        console.error('[api] 数据库约束拦下了一次写入:', pgErrorCode(err), '-', err)
        sendError(res, mapped)
        return
      }

      // 未预期的错误：完整堆栈只进服务端日志，客户端只拿到笼统信息
      console.error('[api] 未处理异常:', err)
      sendError(res, { status: 500, message: '服务器内部错误', code: 'internal_error' })
    }
  }
}

interface RouteError {
  status: number
  message: string
  code: string
}

/** 按操作类型映射约束错误：删除引用冲突为 409，写入关联缺失为 400。 */
function mapDatabaseError(err: unknown, method: HttpMethod): RouteError | null {
  if (isUniqueViolation(err)) {
    return { status: 409, message: '和已有数据冲突了，请检查是否重复。', code: 'conflict' }
  }

  const referencesBlocking =
    isReferenceViolation(err) || pgErrorCode(err) === '23001'

  if (referencesBlocking && method === 'DELETE') {
    return {
      status: 409,
      message: '还有其它数据在引用它，不能删除。可以改为归档。',
      code: 'in_use',
    }
  }

  if (pgErrorCode(err) === '23503' || isCheckViolation(err)) {
    return {
      status: 400,
      message: '数据不符合约束，请检查填写的内容。',
      code: 'invalid_input',
    }
  }

  return null
}
