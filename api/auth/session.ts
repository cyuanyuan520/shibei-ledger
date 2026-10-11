/**
 * GET /api/auth/session — 查询当前会话状态。
 *
 * 前端启动时调用一次，决定是进账簿还是显示密钥输入页。
 * 刻意不返回任何业务数据，只回答「这本账簿你能不能打开」。
 *
 * `auth: false` 是必需的：它的职责就是回答「我有没有会话」，
 * 如果需要会话才能问，这个问题就没法问了。
 * 传入 res 以触发滑动续期 —— 这是应用每次冷启动都会打的一个请求，
 * 正是续期最该发生的位置。
 */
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
