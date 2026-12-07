// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ApiRequest, ApiResponse } from '../../server/_lib/route.ts'
import handler from '../../server/cron/run.ts'

const { jobs } = vi.hoisted(() => ({ jobs: [] as Array<{ name: string; run: ReturnType<typeof vi.fn> }> }))
vi.mock('../../server/_lib/cron-jobs.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/cron-jobs.ts')>(),
  cronJobs: () => jobs,
}))

const SECRET = 'cron-test-secret-0001'

async function request(method: string, authorization?: string, cookie?: string) {
  let body = ''
  const headers: Record<string, string> = {}
  const res = { statusCode: 0, headersSent: false, writableEnded: false,
    setHeader: (name: string, value: unknown) => { headers[name.toLowerCase()] = String(value) },
    end: (chunk: string) => { body = chunk },
  } as unknown as ApiResponse
  await handler({ method, headers: { authorization, cookie } } as ApiRequest, res)
  return { status: res.statusCode, body: JSON.parse(body), headers }
}

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET)
  vi.stubEnv('APP_ACCESS_KEY', 'app-access-key-0001')
  jobs.length = 0
  jobs.push(
    { name: 'recurring-catch-up', run: vi.fn().mockResolvedValue({ today: '2026-10-16', created: 2 }) },
    { name: 'second-job', run: vi.fn().mockResolvedValue({ touched: 1 }) },
  )
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('定时任务入口', () => {
  test.each([undefined, 'Bearer wrong-secret', 'Bearer app-access-key-0001'])(
    '无效鉴权 %s 不执行任务，登录 Cookie 与访问密钥都不能代替',
    async (authorization) => {
      const response = await request('GET', authorization, 'sb_session=browser-cookie')
      expect(response.status).toBe(401)
      for (const job of jobs) expect(job.run).not.toHaveBeenCalled()
    },
  )

  test('未配置 CRON_SECRET 时报缺少环境变量，不会退化成不校验', async () => {
    vi.stubEnv('CRON_SECRET', undefined)
    const response = await request('GET', `Bearer ${SECRET}`)
    expect(response.status).toBe(500)
    expect(response.body.code).toBe('missing_env')
    for (const job of jobs) expect(job.run).not.toHaveBeenCalled()
  })

  test('一次调用按顺序跑完清单里的全部任务', async () => {
    const response = await request('GET', `Bearer ${SECRET}`)
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toContain('no-store')
    expect(response.body.jobs).toMatchObject([
      { name: 'recurring-catch-up', ok: true, result: { today: '2026-10-16', created: 2 } },
      { name: 'second-job', ok: true, result: { touched: 1 } },
    ])
    for (const job of response.body.jobs) expect(typeof job.durationMs).toBe('number')
    for (const job of jobs) expect(job.run).toHaveBeenCalledTimes(1)
    expect(jobs[0].run.mock.invocationCallOrder[0]).toBeLessThan(jobs[1].run.mock.invocationCallOrder[0])
  })

  test('单个任务失败不影响后面的任务，整体报 500', async () => {
    jobs[0].run.mockRejectedValueOnce(new Error('模拟数据库故障'))
    const response = await request('GET', `Bearer ${SECRET}`)
    expect(response.status).toBe(500)
    expect(response.body.jobs[0]).toMatchObject({ name: 'recurring-catch-up', ok: false, error: '模拟数据库故障' })
    expect(response.body.jobs[1]).toMatchObject({ name: 'second-job', ok: true })
    expect(jobs[1].run).toHaveBeenCalledTimes(1)
  })

  test('日志不含密钥，只记录任务与耗时', async () => {
    await request('GET', `Bearer ${SECRET}`)
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls)
    expect(logged).toContain('recurring-catch-up')
    expect(logged).not.toContain(SECRET)
  })

  test('只接受 GET，其它方法返回 405', async () => {
    const response = await request('POST', `Bearer ${SECRET}`)
    expect(response.status).toBe(405)
    expect(response.headers.allow).toBe('GET')
  })
})
