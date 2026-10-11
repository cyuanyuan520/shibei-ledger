/**
 * POST /api/auth/logout — 清除会话 Cookie。
 *
 * 不需要已有会话（auth: false）：重复登出应该是幂等的成功，而不是 401。
 *
 * 已知取舍：这是无状态 JWT，服务端不维护黑名单，所以登出只清本机 Cookie ——
 * 被复制走的 token 在其到期前仍然有效。单用户自部署下可以接受。
 * 需要「所有设备强制下线」时，更换 SESSION_SECRET 即可让全部 token 立即失效。
 */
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
