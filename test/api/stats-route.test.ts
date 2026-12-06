// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { StatsResponse } from '../../shared/contracts.ts'
import type { ApiRequest, ApiResponse } from '../../server/_lib/route.ts'
import handler from '../../server/stats.ts'

const { sqlTag, session } = vi.hoisted(() => ({ sqlTag: vi.fn(), session: vi.fn() }))
vi.mock('../../server/_lib/db.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/db.ts')>(),
  sql: () => sqlTag,
}))
vi.mock('../../server/_lib/auth.ts', () => ({ requireSession: session }))

async function request(query: ApiRequest['query']) {
  let body = ''
  const res = {
    statusCode: 0, headersSent: false, writableEnded: false,
    setHeader: vi.fn(), end: (chunk: string) => { body = chunk },
  }
  await handler({ method: 'GET', headers: {}, query } as ApiRequest, res as unknown as ApiResponse)
  return { status: res.statusCode, body: JSON.parse(body) as StatsResponse & { code?: string } }
}

beforeEach(() => {
  vi.stubEnv('APP_TIME_ZONE', 'Asia/Shanghai')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-03-14T17:00:00Z'))
  sqlTag.mockReset()
  sqlTag.mockResolvedValue([])
  session.mockReset()
  session.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('统计接口', () => {
  test('使用应用时区，并在一个聚合查询中获取分类、笔数和最大单笔', async () => {
    sqlTag.mockResolvedValue([{
      month: '2026-03', date: '2026-03-01', kind: 'expense',
      category_id: 'food', category_name: '餐饮', category_icon: null,
      amount_cents: '2100', txn_count: '3', maximum_cents: '1000', small_cents: '1200',
    }])
    const result = await request({})
    expect(result.status).toBe(200)
    expect(result.body.today).toBe('2026-03-15')
    expect(result.body.month).toBe('2026-03')
    expect(result.body.counts.expense).toBe(3)
    expect(result.body.largestExpenseCents).toBe(1000)
    expect(result.body.smallExpenseCents).toBe(1200)
    expect(sqlTag).toHaveBeenCalledTimes(1)
    expect(session).toHaveBeenCalledTimes(1)
    const [strings, from, to] = sqlTag.mock.calls[0]!
    expect(strings.join('')).toContain('max(t.amount_cents) as maximum_cents')
    expect(strings.join('')).toContain('as small_cents')
    expect(strings.join('')).toContain('coalesce(c.parent_id, c.id) as category_id')
    expect(from).toBe('2025-10-01')
    expect(to).toBe('2026-03-31')
  })

  test('12 个月范围限定为正确首尾日期，完整补齐月份', async () => {
    const result = await request({ month: '2026-01', months: '12' })
    expect(result.status).toBe(200)
    expect(sqlTag.mock.calls[0]!.slice(1)).toEqual(['2025-02-01', '2026-01-31'])
    expect(result.body.monthlyTrend).toHaveLength(12)
    expect(result.body.daily).toHaveLength(31)
  })

  test('无效趋势范围在查询数据库前被拒绝', async () => {
    const result = await request({ month: '2026-03', months: '13' })
    expect(result.status).toBe(400)
    expect(result.body.code).toBe('invalid_input')
    expect(sqlTag).not.toHaveBeenCalled()
  })
})
