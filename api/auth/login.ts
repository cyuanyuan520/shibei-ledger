/** 登录校验访问密钥并签发会话，保留同源校验与限流，不要求已有会话。 */
import { z } from 'zod'
import { issueSessionToken, setSessionCookie, verifyAccessKey } from '../_lib/auth.ts'
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_lib/rate-limit.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'

const bodySchema = z.object({
  key: z.string().min(1, '请输入访问密钥').max(512, '访问密钥过长'),
})

export default route(
  {
    POST: async (req, res) => {
      assertLoginAllowed(req)

      const { key } = parseBody(req, bodySchema)

      // 部署配置错误不计入登录失败次数。
      const ok = await verifyAccessKey(key)

      if (!ok) {
        recordLoginFailure(req)
        throw new ApiError(401, '访问密钥不正确', 'invalid_key')
      }

      recordLoginSuccess(req)
      const { token, maxAge } = await issueSessionToken()
      setSessionCookie(req, res, token, maxAge)

      json(res, 200, { authenticated: true, expiresInSeconds: maxAge })
    },
  },
  { auth: false },
)
