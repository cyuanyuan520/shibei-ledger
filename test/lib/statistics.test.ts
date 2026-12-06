import { describe, expect, test } from 'vitest'
import type { DailyPointDto } from '@shared/contracts'
import { analyzeDays, formatPercent } from '@/lib/statistics'

function days(count = 31): DailyPointDto[] {
  return Array.from({ length: count }, (_, index) => ({
    date: `2026-03-${String(index + 1).padStart(2, '0')}`,
    expenseCents: 0, incomeCents: 0,
  }))
}

describe('每日统计', () => {
  test('已过天数、活动天数与日均不包含未来日期', () => {
    const daily = days()
    daily[0]!.expenseCents = 101
    daily[2]!.expenseCents = 203
    daily[15]!.expenseCents = 99999
    const result = analyzeDays(daily, 'expense', '2026-03-15')
    expect(result.observedDays).toBe(15)
    expect(result.activeDays).toBe(2)
    expect(result.averageDailyCents).toBe(20)
    expect(result.peakDay).toEqual({ date: '2026-03-03', value: 203 })
  })

  test('收入方向仅统计收入活动，支出不使收入天数增加', () => {
    const daily = days()
    daily[0]!.expenseCents = 500
    daily[2]!.incomeCents = 1200
    const result = analyzeDays(daily, 'income', '2026-03-15')
    expect(result.activeDays).toBe(1)
    expect(result.averageDailyCents).toBe(80)
    expect(result.peakDay!.date).toBe('2026-03-03')
  })

  test('无记录日均为零，未来月份没有已过天数时不伪造日均', () => {
    const empty = analyzeDays(days(), 'expense', '2026-03-15')
    expect(empty.averageDailyCents).toBe(0)
    expect(empty.peakDay).toBeNull()
    const future = analyzeDays(days(), 'expense', '2026-02-15')
    expect(future.observedDays).toBe(0)
    expect(future.averageDailyCents).toBeNull()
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
    expect(reversed[0]!.date).toBe('2026-03-31')
  })

  test('百分比保留一位小数，负数使用减号，零不加符号', () => {
    expect(formatPercent(0.125)).toBe('12.5%')
    expect(formatPercent(0.125, true)).toBe('+12.5%')
    expect(formatPercent(-0.25, true)).toBe('−25.0%')
    expect(formatPercent(0, true)).toBe('0.0%')
  })
})
