/** 退出仅清除本机 Cookie，已复制的 token 在过期前仍有效；更换签名密钥可使所有会话失效。 */
import { clearSessionCookie } from '../_lib/auth.ts'
import { json, route } from '../_lib/route.ts'

export default route(
  {
    POST: async (_req, res) => {
      clearSessionCookie(res)
      json(res, 200, { authenticated: false })
    },
  },
  { auth: false },
)
