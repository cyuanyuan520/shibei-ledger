/**
 * 路由装配：方法分发 + 安全默认 + 错误边界。
 *
 * 单独成文件的原因：它同时需要 http.ts 的原语与 auth.ts 的会话校验，
 * 放在 http.ts 里会与 auth.ts 形成循环引用。
 *
 * 「安全默认」是这里的核心设计：
 *   - `auth` 默认为 **true**。Phase 2 会有十几个数据接口，忘记写鉴权是最容易犯
 *     也最致命的错误。默认开启后，忘记鉴权得到的是本地立刻可见的 401，
 *     而不是线上静默的数据裸奔。要放行必须显式写 `{ auth: false }`。
 *   - `sameOrigin` 默认为 true。对没有 Origin 头的请求（GET、非浏览器客户端）
 *     自动放行，所以不会妨碍正常使用。
 */
import { isCheckViolation, isReferenceViolation, isUniqueViolation, pgErrorCode } from './db.ts'
import { requireSession } from './auth.ts'
import {
  ApiError,
  assertSameOrigin,
  json,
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
}

export function route(
  handlers: Partial<Record<HttpMethod, Handler>>,
  options: RouteOptions = {},
): Handler {
  const { auth = true, sameOrigin = true } = options

  return async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase() as HttpMethod
    const handler = handlers[method]

    try {
      if (!handler) {
        res.setHeader('allow', Object.keys(handlers).join(', '))
        json(res, 405, { error: '不支持的请求方法', code: 'method_not_allowed' })
        return
      }

      if (sameOrigin) assertSameOrigin(req)
      if (auth) await requireSession(req, res)

      await handler(req, res)
    } catch (err) {
      // 已经写出部分响应时，只能把它结束掉。
      // 不处理的话请求会挂到网关超时 —— 用户看到的是转圈，不是报错。
      if (res.headersSent) {
        if (!res.writableEnded) res.end()
        return
      }

      if (err instanceof ApiError) {
        json(res, err.status, { error: err.message, code: err.code })
        return
      }

      // 数据库约束违例是「可预期的业务错误」，不是 500。
      // 收口在这里而不是每个接口各写一遍 —— 上一轮就是因此有六处返回了 500。
      const mapped = mapDatabaseError(err, method)
      if (mapped) {
        console.error('[api] 数据库约束拦下了一次写入:', pgErrorCode(err), '-', err)
        json(res, mapped.status, { error: mapped.message, code: mapped.code })
        return
      }

      // 未预期的错误：完整堆栈只进服务端日志，客户端只拿到笼统信息
      console.error('[api] 未处理异常:', err)
      json(res, 500, { error: '服务器内部错误', code: 'internal_error' })
    }
  }
}

interface MappedError {
  status: number
  message: string
  code: string
}

/**
 * 把 Postgres 约束违例翻译成合适的 HTTP 状态。
 *
 * 唯一约束没法按语义细分（不同表的冲突含义不同），所以给出通用但准确的说法；
 * 其余映射都依赖方法，因为同一个 SQLSTATE 在不同动作下含义相反 ——
 * `23503` 在 DELETE 时是「还被引用着」（409），在 POST/PATCH 时是
 * 「指定的关联行不存在」（400），不能一概而论。
 */
function mapDatabaseError(err: unknown, method: HttpMethod): MappedError | null {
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
