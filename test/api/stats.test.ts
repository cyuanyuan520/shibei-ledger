// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { buildStats, type StatsGroup } from '../../server/_lib/stats.ts'

function group(
  date: string, kind: StatsGroup['kind'], amountCents: number,
  overrides: Partial<StatsGroup> = {},
): StatsGroup {
  return {
    month: date.slice(0, 7), date, kind, amountCents, count: 1,
    maximumCents: amountCents, categoryId: 'food', categoryName: '餐饮', categoryIcon: null,
    smallCents: kind === 'expense' && amountCents <= 2000 ? amountCents : 0,
    ...overrides,
  }
}

const groups = [
  group('2026-02-01', 'expense', 1000, { count: 2, maximumCents: 600 }),
  group('2026-02-20', 'expense', 800),
  group('2026-03-01', 'expense', 1500, { count: 3, maximumCents: 800 }),
  group('2026-03-03', 'expense', 500, { categoryId: null, categoryName: null }),
  group('2026-03-03', 'income', 6000, { categoryId: 'salary', categoryName: '工资' }),
  group('2026-03-05', 'transfer', 90000, { count: 2, categoryId: null, categoryName: null }),
  group('2026-03-20', 'expense', 2500),
]

describe('统计聚合', () => {
  test('月合计保留未来账目，转账只计笔数，不影响收支和最大单笔', () => {
    const stats = buildStats(groups, '2026-03', 6, '2026-03-15')
    expect(stats.totals).toEqual({ expenseCents: 4500, incomeCents: 6000, balanceCents: 1500, count: 8 })
    expect(stats.counts).toEqual({ expense: 5, income: 1, transfer: 2 })
    expect(stats.largestExpenseCents).toBe(2500)
    expect(stats.largestIncomeCents).toBe(6000)
    // 只有支出、且单笔不超过 20 元的金额进入拿铁因子。
    expect(stats.smallExpenseCents).toBe(2000)
    expect(stats.futureRecordCount).toBe(1)
    expect(stats.expenseByCategory.map((item) => [item.name, item.amountCents, item.count])).toEqual([
      ['餐饮', 4000, 4], ['未分类', 500, 1],
    ])
    expect(stats.incomeByCategory).toHaveLength(1)
    expect(stats.expenseByCategory.reduce((sum, item) => sum + item.share, 0)).toBeCloseTo(1)
  })

  test('最大单笔取交易最大值，不误用同日合计或分类合计', () => {
    const stats = buildStats([group('2026-03-01', 'expense', 2100, { count: 3, maximumCents: 1000 })], '2026-03', 6, '2026-03-15')
    expect(stats.daily[0]!.expenseCents).toBe(2100)
    expect(stats.largestExpenseCents).toBe(1000)
    expect(stats.counts.expense).toBe(3)
  })

  test('当前月同期截取双方相同天数，月合计与完整上月不受截取影响', () => {
    const stats = buildStats(groups, '2026-03', 6, '2026-03-15')
    expect(stats.comparison).toMatchObject({
      mode: 'same-period', currentFrom: '2026-03-01', currentTo: '2026-03-15',
      previousFrom: '2026-02-01', previousTo: '2026-02-15',
      current: { expenseCents: 2000, incomeCents: 6000, balanceCents: 4000 },
      previous: { expenseCents: 1000, incomeCents: 0, balanceCents: -1000 },
    })
    expect(stats.previous).toEqual({ month: '2026-02', expenseCents: 1800, incomeCents: 0, balanceCents: -1800 })
    expect(stats.comparison!.expenseChanges).toEqual(expect.arrayContaining([
      { categoryId: 'food', name: '餐饮', currentCents: 1500, previousCents: 1000 },
      { categoryId: null, name: '未分类', currentCents: 500, previousCents: 0 },
    ]))
  })

  test('当前月比上月长时，双方都截取到上月最后一天', () => {
    const stats = buildStats([
      group('2026-02-28', 'expense', 150), group('2026-03-01', 'expense', 200), group('2026-03-29', 'expense', 500),
    ], '2026-03', 6, '2026-03-31')
    expect(stats.comparison!.currentTo).toBe('2026-03-28')
    expect(stats.comparison!.previousTo).toBe('2026-02-28')
    expect(stats.comparison!.current.expenseCents).toBe(200)
    expect(stats.totals.expenseCents).toBe(700)
  })

  test('历史月比较双方整月，包含月末记录', () => {
    const stats = buildStats([
      group('2026-01-31', 'expense', 250), group('2026-02-28', 'expense', 150),
    ], '2026-02', 6, '2026-03-15')
    expect(stats.comparison).toMatchObject({
      mode: 'full-month', currentTo: '2026-02-28', previousTo: '2026-01-31',
      current: { expenseCents: 150 }, previous: { expenseCents: 250 },
    })
  })

  test('分类变化包含上月有、所选月没有的分类，并按金额变化排序', () => {
    const stats = buildStats([
      group('2026-02-01', 'expense', 2000, { categoryId: 'rent', categoryName: '住房' }),
      group('2026-02-01', 'expense', 1000), group('2026-03-01', 'expense', 1500),
    ], '2026-03', 6, '2026-03-15')
    expect(stats.comparison!.expenseChanges).toEqual([
      { categoryId: 'rent', name: '住房', currentCents: 0, previousCents: 2000 },
      { categoryId: 'food', name: '餐饮', currentCents: 1500, previousCents: 1000 },
    ])
  })

  test('上月可比期间只有转账时不计算变化', () => {
    const stats = buildStats([group('2026-02-01', 'transfer', 10000)], '2026-03', 6, '2026-03-15')
    expect(stats.previous).toBeNull()
    expect(stats.comparison).toBeNull()
    expect(stats.monthlyTrend.at(-2)).toEqual({ month: '2026-02', expenseCents: 0, incomeCents: 0, balanceCents: 0 })
  })

  test('上月整月有收支但同期没有时，不用整月数据冒充同期', () => {
    const stats = buildStats([group('2026-02-20', 'income', 1000)], '2026-03', 6, '2026-03-15')
    expect(stats.previous).not.toBeNull()
    expect(stats.comparison).toBeNull()
  })

  test('上月单一收支金额为零仍保留金额对比，不生成无穷比例', () => {
    const stats = buildStats([
      group('2026-02-01', 'income', 1000), group('2026-03-01', 'expense', 500),
    ], '2026-03', 6, '2026-03-15')
    expect(stats.comparison!.previous.expenseCents).toBe(0)
    expect(stats.comparison!.current.expenseCents).toBe(500)
    expect(stats.comparison!.expenseChanges).toHaveLength(1)
  })

  test.each([['2024-02', 29], ['2026-02', 28], ['2026-04', 30], ['2026-03', 31]] as const)(
    '%s 补齐 %i 个日期，空账簿不返回 NaN', (month, days) => {
      const stats = buildStats([], month, 6, '2026-03-15')
      expect(stats.daily).toHaveLength(days)
      expect(stats.daily[0]!.date).toBe(`${month}-01`)
      expect(stats.daily.at(-1)!.date).toBe(`${month}-${days}`)
      expect(stats.totals.count).toBe(0)
      expect(stats.largestExpenseCents).toBe(0)
      expect(stats.comparison).toBeNull()
      expect(stats.monthlyTrend).toHaveLength(6)
    },
  )

  test('12 个月趋势正确跨年，保留零金额月份', () => {
    const stats = buildStats([group('2025-12-31', 'expense', 999)], '2026-01', 12, '2026-03-15')
    expect(stats.monthlyTrend[0]!.month).toBe('2025-02')
    expect(stats.monthlyTrend.at(-1)!.month).toBe('2026-01')
    expect(stats.monthlyTrend.find((point) => point.month === '2025-12')!.expenseCents).toBe(999)
    expect(stats.monthlyTrend.at(-1)!.expenseCents).toBe(0)
    expect(stats.previous!.month).toBe('2025-12')
  })

  test('未来月份保留已记录账目，但不进行上月对比', () => {
    const stats = buildStats([group('2026-03-01', 'income', 1000), group('2026-04-01', 'expense', 500)], '2026-04', 6, '2026-03-15')
    expect(stats.totals.expenseCents).toBe(500)
    expect(stats.futureRecordCount).toBe(1)
    expect(stats.comparison).toBeNull()
  })
})
