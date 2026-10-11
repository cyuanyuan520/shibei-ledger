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
      if (res.writableEnded) return

      if (err instanceof ApiError) {
        json(res, err.status, { error: err.message, code: err.code })
        return
      }

      // 未预期的错误：完整堆栈只进服务端日志，客户端只拿到笼统信息
      console.error('[api] 未处理异常:', err)
      json(res, 500, { error: '服务器内部错误', code: 'internal_error' })
    }
  }
}
