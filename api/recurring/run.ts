/**
 * POST /api/recurring/run —— 把该发生的账补出来。
 *
 * 幂等：同一分钟内调十次和调一次的结果一样（`txn_recurring_unique`
 * 部分唯一索引 + 水位线共同保证）。所以前端可以放心重复调用。
 *
 * ── 为什么会有 pending ──
 *
 * 单次请求能写的行数有上限（Vercel 函数有执行时限），而这个上限是
 * **整次请求共享**的。积压量超过上限时本轮只补一部分，返回 `pending: true`，
 * 由调用方再发一次 —— 而不是默默把剩下的推到下一天。
 *
 * 超出部分不会丢：水位线只推过确实写进去的那些天。
 */
import type { RecurringRunResponse } from '../../shared/contracts.ts'
import { todayInAppZone } from '../_lib/period.ts'
import { runCatchUp } from '../_lib/recurring.ts'
import { json, route } from '../_lib/route.ts'

export default route({
  POST: async (_req, res) => {
    const result = await runCatchUp(todayInAppZone())
    const payload: RecurringRunResponse = result
    json(res, 200, payload)
  },
})
