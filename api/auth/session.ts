/** 查询会话状态并按需续期，不返回业务数据，也不要求已有会话。 */
import { readSession } from '../_lib/auth.ts'
import { json, route } from '../_lib/route.ts'

export default route(
  {
    GET: async (req, res) => {
      json(res, 200, { authenticated: (await readSession(req, res)) !== null })
    },
  },
  { auth: false },
)
