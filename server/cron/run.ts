/** 定时任务唯一入口：Vercel Cron 用 Bearer 密钥调用，一次跑完整份任务清单。 */
import type { CronRunResponse } from '../../shared/contracts.ts'
import { verifyCronSecret } from '../_lib/auth.ts'
import { cronJobs, runCronJobs } from '../_lib/cron-jobs.ts'
import { ApiError, json, route } from '../_lib/route.ts'

export default route({
  GET: async (req, res) => {
    const authorization = req.headers.authorization
    if (!authorization?.startsWith('Bearer ') || !await verifyCronSecret(authorization.slice(7))) {
      throw new ApiError(401, '定时任务密钥无效', 'unauthorized')
    }

    const startedAt = Date.now()
    const jobs = await runCronJobs(cronJobs())
    const failed = jobs.filter((job) => !job.ok).length
    console.info('[cron]', {
      durationMs: Date.now() - startedAt,
      failed,
      jobs: jobs.map((job) => ({ name: job.name, ok: job.ok, durationMs: job.durationMs })),
    })

    const payload: CronRunResponse = { jobs }
    // 有任务失败就报 500：Vercel 不会重试，但日志里能一眼看出这次没跑全。
    json(res, failed > 0 ? 500 : 200, payload)
  },
}, { auth: false })
