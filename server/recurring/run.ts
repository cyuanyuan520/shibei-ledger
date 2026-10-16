/** 补记到期账目，支持重复调用；额度不足时返回 pending，调用方可继续请求。 */
import type { RecurringRunResponse } from '../../shared/contracts.ts'
import { requireSession } from '../_lib/auth.ts'
import { todayInAppZone } from '../_lib/period.ts'
import { runCatchUp } from '../_lib/recurring.ts'
import { ApiError, json, route } from '../_lib/route.ts'

export default route({
  GET: async (req, res) => {
    const secret = process.env.CRON_SECRET
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
      throw new ApiError(401, '定时任务密钥无效', 'unauthorized')
    }

    const today = todayInAppZone()
    const result = await runCatchUp(today)
    console.info('[recurring:cron]', { today, ...result })
    json(res, result.pending ? 503 : 200, result)
  },
  POST: async (req, res) => {
    await requireSession(req, res)
    const result = await runCatchUp(todayInAppZone())
    const payload: RecurringRunResponse = result
    json(res, 200, payload)
  },
}, { auth: false })
