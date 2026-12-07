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
  db: () => { throw new Error('周期补记测试不得访问数据库') },
}))

async function request(method: string, cookie?: string) {
  let body = ''
  const headers: Record<string, string> = {}
  const res = { statusCode: 0, headersSent: false, writableEnded: false,
    setHeader: (name: string, value: unknown) => { headers[name.toLowerCase()] = String(value) },
    end: (chunk: string) => { body = chunk },
  } as unknown as ApiResponse
  await handler({ method, headers: { cookie } } as ApiRequest, res)
  return { status: res.statusCode, body: JSON.parse(body), headers }
}

beforeEach(() => {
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

describe('周期账目补记', () => {
  test('补记只接受登录会话，未登录不写库', async () => {
    session.mockRejectedValueOnce(new ApiError(401, '请先登录', 'unauthorized'))
    const response = await request('POST')
    expect(response.status).toBe(401)
    expect(session).toHaveBeenCalledTimes(1)
    expect(catchUp).not.toHaveBeenCalled()
  })

  test('按应用时区取当天并补记，响应不缓存', async () => {
    const response = await request('POST')
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ rules: 1, created: 1, pending: false })
    expect(catchUp).toHaveBeenCalledExactlyOnceWith('2026-10-16')
    expect(response.headers['cache-control']).toContain('no-store')
  })

  test('补记额度用完时报告未完成，供调用方继续请求', async () => {
    catchUp.mockResolvedValueOnce({ rules: 1, created: 800, pending: true })
    const pending = await request('POST')
    expect(pending.status).toBe(200)
    expect(pending.body.pending).toBe(true)
  })

  test('异常不会返回成功', async () => {
    catchUp.mockRejectedValueOnce(new Error('模拟数据库故障'))
    expect((await request('POST')).status).toBe(500)
  })

  test('未声明的方法返回 405，方法列表只剩 POST', async () => {
    const response = await request('GET')
    expect(response.status).toBe(405)
    expect(response.headers.allow).toBe('POST')
    expect(catchUp).not.toHaveBeenCalled()
  })
})
