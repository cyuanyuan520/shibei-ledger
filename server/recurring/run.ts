/** 补记到期账目，支持重复调用；额度不足时返回 pending，调用方可继续请求。 */
import type { RecurringRunResponse } from '../../shared/contracts.ts'
import { todayInAppZone } from '../_lib/period.ts'
import { runCatchUp } from '../_lib/recurring.ts'
import { json, route } from '../_lib/route.ts'

export default route({
  POST: async (_req, res) => {
    const today = todayInAppZone()
    const result = await runCatchUp(today)
    console.info('[recurring:catch-up]', { today, ...result })
    const payload: RecurringRunResponse = result
    json(res, 200, payload)
  },
})
