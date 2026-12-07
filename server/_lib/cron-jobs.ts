/**
 * 定时任务清单。
 *
 * Vercel 只配置一个 cron 入口（`GET /api/cron`），每次调用按数组顺序把任务跑完，
 * 所以在 vercel.json 里加任务不需要新增 cron 条目 —— 只在这里追加一项即可。
 * 需要不同频率的任务自己看日期决定要不要干活，不要为它单开一条 cron。
 */
import type { CronJobResult } from '../../shared/contracts.ts'
import { todayInAppZone } from './period.ts'
import { runCatchUp } from './recurring.ts'

export interface CronJob {
  /** 任务名，会出现在响应与日志里 */
  name: string
  /** 跑一次，返回的字段原样放进响应 */
  run: () => Promise<Record<string, unknown>>
}

/** 每次调用现取，避免请求之间共享可变数组。 */
export function cronJobs(): CronJob[] {
  return [
    {
      name: 'recurring-catch-up',
      run: async () => {
        const today = todayInAppZone()
        const result = await runCatchUp(today)
        return { today, ...result }
      },
    },
  ]
}

/** 按顺序执行全部任务：单个任务失败不影响后面的任务。 */
export async function runCronJobs(
  jobs: CronJob[] = cronJobs(),
): Promise<CronJobResult[]> {
  const results: CronJobResult[] = []

  for (const job of jobs) {
    const startedAt = Date.now()
    try {
      const result = await job.run()
      results.push({ name: job.name, ok: true, durationMs: Date.now() - startedAt, result })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[cron:failed]', { job: job.name, message })
      results.push({ name: job.name, ok: false, durationMs: Date.now() - startedAt, error: message })
    }
  }

  return results
}
