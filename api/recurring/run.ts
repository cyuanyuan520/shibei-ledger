/**
 * POST /api/recurring/run —— 把该发生的账补出来。
 *
 * 幂等：同一分钟内调十次和调一次的结果一样（`txn_recurring_unique`
 * 部分唯一索引 + 水位线共同保证）。所以前端可以在每次打开应用时放心调用。
 *
 * 前端只在 `GET /api/auth/session` 返回 `recurringDue: true` 时才调它 ——
 * 那是「今天还没处理过」的信号。没有周期规则的用户永远不会有这个开销，
 * 有规则的用户每天也只多一次请求。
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
