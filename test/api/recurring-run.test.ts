// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiError, type ApiRequest, type ApiResponse } from '../../server/_lib/route.ts'
import handler from '../../server/recurring/run.ts'

const { catchUp, session } = vi.hoisted(() => ({ catchUp: vi.fn(), session: vi.fn() }))
vi.mock('../../server/_lib/recurring.ts', () => ({ runCatchUp: catchUp }))
vi.mock('../../server/_lib/auth.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/auth.ts')>(),
  requireSession: session,
}))
vi.mock('../../server/_lib/db.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/db.ts')>(),
  db: () => { throw new Error('周期触发测试不得访问数据库') },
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
  vi.stubEnv('APP_ACCESS_KEY', SECRET)
  vi.stubEnv('CRON_SECRET', undefined)
  vi.stubEnv('APP_TIME_ZONE', 'Asia/Shanghai')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-15T17:30:00Z'))
  catchUp.mockReset().mockResolvedValue({ rules: 1, created: 1, pending: false })
  session.mockReset().mockResolvedValue(undefined)
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('Vercel 周期补记触发', () => {
  test.each([undefined, 'Bearer wrong-secret', SECRET])('无效鉴权 %s 不执行补记，登录 Cookie 不能代替 Cron 密钥', async (authorization) => {
    const response = await request('GET', authorization, 'sb_session=browser-cookie')
    expect(response.status).toBe(401)
    expect(catchUp).not.toHaveBeenCalled()
    expect(session).not.toHaveBeenCalled()
  })

  test.each(['', undefined])('未配置访问密钥 %s 时拒绝请求，避免 Bearer undefined 绕过', async (secret) => {
    vi.stubEnv('APP_ACCESS_KEY', secret)
    const response = await request('GET', `Bearer ${secret}`)
    expect(response.status).toBe(500)
    expect(response.body.code).toBe('missing_env')
    expect(catchUp).not.toHaveBeenCalled()
  })

  test('Cron 复用 APP_ACCESS_KEY，按应用时区补记且响应不缓存、日志不含密钥', async () => {
    const response = await request('GET', `Bearer ${SECRET}`)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ rules: 1, created: 1, pending: false })
    expect(catchUp).toHaveBeenCalledExactlyOnceWith('2026-10-16')
    expect(session).not.toHaveBeenCalled()
    expect(response.headers['cache-control']).toContain('no-store')
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain(SECRET)
  })

  test('补记额度用完时报告未完成；异常也不会返回成功', async () => {
    catchUp.mockResolvedValueOnce({ rules: 1, created: 800, pending: true })
    const pending = await request('GET', `Bearer ${SECRET}`)
    expect(pending.status).toBe(503)
    expect(pending.body.pending).toBe(true)
    catchUp.mockRejectedValueOnce(new Error('模拟数据库故障'))
    expect((await request('GET', `Bearer ${SECRET}`)).status).toBe(500)
  })

  test('原 POST 仍要求登录，Cron 密钥不能代替用户会话', async () => {
    session.mockRejectedValueOnce(new ApiError(401, '请先登录', 'unauthorized'))
    expect((await request('POST', `Bearer ${SECRET}`)).status).toBe(401)
    expect(session).toHaveBeenCalledTimes(1)
    expect(catchUp).not.toHaveBeenCalled()

    catchUp.mockResolvedValueOnce({ rules: 1, created: 800, pending: true })
    const response = await request('POST')
    expect(response.status).toBe(200)
    expect(response.body.pending).toBe(true)
    expect(catchUp).toHaveBeenCalledExactlyOnceWith('2026-10-16')
  })

  test('未声明的方法返回 405，并列出 GET 与 POST', async () => {
    const response = await request('PUT', `Bearer ${SECRET}`)
    expect(response.status).toBe(405)
    expect(response.headers.allow).toBe('GET, POST')
    expect(catchUp).not.toHaveBeenCalled()
  })
})
