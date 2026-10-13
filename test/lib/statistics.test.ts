import { describe, expect, test } from 'vitest'
import type { DailyPointDto } from '@shared/contracts'
import { analyzeDays, budgetPace, changeRatio, formatPercent } from '@/lib/statistics'

function days(count = 31): DailyPointDto[] {
  return Array.from({ length: count }, (_, index) => ({
    date: `2026-03-${String(index + 1).padStart(2, '0')}`,
    expenseCents: 0, incomeCents: 0,
  }))
}

describe('消费习惯与预算计算', () => {
  test('活动天数、日均和连续无支出天数不包含未来日期', () => {
    const daily = days()
    daily[0]!.expenseCents = 101
    daily[2]!.expenseCents = 203
    daily[15]!.expenseCents = 99999
    const result = analyzeDays(daily, 'expense', '2026-03-15')
    expect(result.observedDays).toBe(15)
    expect(result.activeDays).toBe(2)
    expect(result.noActivityDays).toBe(13)
    expect(result.longestNoActivityStreak).toBe(12)
    expect(result.averageDailyCents).toBe(20)
    expect(result.averageActiveDayCents).toBe(152)
    expect(result.expenseToDateCents).toBe(304)
    expect(result.peakDay).toEqual({ date: '2026-03-03', value: 203 })
    expect(result.leastDay).toEqual({ date: '2026-03-01', value: 101 })
  })

  test('收入方向仅统计收入活动，支出不使收入天数增加', () => {
    const daily = days()
    daily[0]!.expenseCents = 500
    daily[2]!.incomeCents = 1200
    const result = analyzeDays(daily, 'income', '2026-03-15')
    expect(result.activeDays).toBe(1)
    expect(result.averageDailyCents).toBe(80)
    expect(result.averageActiveDayCents).toBe(1200)
    expect(result.peakDay!.date).toBe('2026-03-03')
  })

  test('无记录日均为零，未来月份没有已过天数时不伪造日均或连续天数', () => {
    const empty = analyzeDays(days(), 'expense', '2026-03-15')
    expect(empty.averageDailyCents).toBe(0)
    expect(empty.averageActiveDayCents).toBeNull()
    expect(empty.noActivityDays).toBe(15)
    expect(empty.longestNoActivityStreak).toBe(15)
    const future = analyzeDays(days(), 'expense', '2026-02-15')
    expect(future.observedDays).toBe(0)
    expect(future.averageDailyCents).toBeNull()
    expect(future.longestNoActivityStreak).toBe(0)
    expect(future.peakDay).toBeNull()
  })

  test('历史月份按完整日期统计，金额并列取最早日期且不修改输入顺序', () => {
    const daily = days()
    daily[0]!.expenseCents = 100
    daily[2]!.expenseCents = 100
    const reversed = [...daily].reverse()
    const result = analyzeDays(reversed, 'expense', '2026-04-15')
    expect(result.observedDays).toBe(31)
    expect(result.peakDay!.date).toBe('2026-03-01')
    expect(result.leastDay!.date).toBe('2026-03-01')
    expect(reversed[0]!.date).toBe('2026-03-31')
  })

  test('星期日均按该星期实际出现次数计算，而不是直接比较合计', () => {
    const daily = days()
    for (const index of [1, 8, 15, 22, 29]) daily[index]!.expenseCents = 100
    daily[3]!.expenseCents = 450
    const result = analyzeDays(daily, 'expense', '2026-03-31')
    expect(result.weekdays[0]).toEqual({ label: '一', days: 5, amountCents: 500, averageCents: 100 })
    expect(result.weekdays[2]).toEqual({ label: '三', days: 4, amountCents: 450, averageCents: 113 })
    expect(result.weekdays.reduce((sum, day) => sum + day.days, 0)).toBe(31)
    expect(result.weekdays.reduce((sum, day) => sum + day.amountCents, 0)).toBe(950)
  })

  test.each([
    [150, 100, 0.5], [0, 100, -1], [100, 100, 0], [500, 0, null], [0, 0, null],
  ] as const)('金额 %i 相对 %i 的变化比例', (current, previous, expected) => {
    expect(changeRatio(current, previous)).toBe(expected)
  })

  test('百分比保留一位小数，负数使用减号，零不加符号', () => {
    expect(formatPercent(0.125)).toBe('12.5%')
    expect(formatPercent(0.125, true)).toBe('+12.5%')
    expect(formatPercent(-0.25, true)).toBe('−25.0%')
    expect(formatPercent(0, true)).toBe('0.0%')
  })

  test('预算剩余日均向下取整，月底估算不包括未来账目', () => {
    expect(budgetPace(10000, 4500, 3000, 15, 31)).toEqual({
      remainingDailyCents: 343, estimatedMonthCents: 6200,
    })
  })

  test('超预算的日均额度为零，月末和无已过日期时不除以零', () => {
    expect(budgetPace(1000, 2000, 2000, 15, 31).remainingDailyCents).toBe(0)
    expect(budgetPace(1000, 500, 500, 31, 31).remainingDailyCents).toBeNull()
    expect(budgetPace(1000, 0, 0, 0, 31).estimatedMonthCents).toBeNull()
  })
})
