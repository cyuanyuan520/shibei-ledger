import type { DailyPointDto } from '@shared/contracts'

export type StatsSide = 'expense' | 'income'

export function sideAmount(point: { expenseCents: number; incomeCents: number }, side: StatsSide): number {
  return side === 'expense' ? point.expenseCents : point.incomeCents
}

export function changeRatio(currentCents: number, previousCents: number): number | null {
  return previousCents > 0 ? (currentCents - previousCents) / previousCents : null
}

/** 未来日期不计入消费天数、连续天数或星期日均。 */
export function analyzeDays(daily: DailyPointDto[], side: StatsSide, today: string) {
  const observed = daily.filter((day) => day.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  const weekdays = ['一', '二', '三', '四', '五', '六', '日'].map((label) => ({
    label, amountCents: 0, days: 0, averageCents: 0,
  }))
  let activeDays = 0
  let amountCents = 0
  let expenseToDateCents = 0
  let streak = 0
  let longestNoActivityStreak = 0
  let peakDay: { date: string; value: number } | null = null
  let leastDay: { date: string; value: number } | null = null
  for (const day of observed) {
    const value = sideAmount(day, side)
    amountCents += value
    expenseToDateCents += day.expenseCents
    if (value > 0) {
      activeDays += 1
      streak = 0
      if (peakDay === null || value > peakDay.value) peakDay = { date: day.date, value }
      if (leastDay === null || value < leastDay.value) leastDay = { date: day.date, value }
    } else {
      streak += 1
      longestNoActivityStreak = Math.max(longestNoActivityStreak, streak)
    }
    const index = (new Date(`${day.date}T00:00:00Z`).getUTCDay() + 6) % 7
    const weekday = weekdays[index]!
    weekday.amountCents += value
    weekday.days += 1
  }
  for (const weekday of weekdays) {
    weekday.averageCents = weekday.days === 0 ? 0 : Math.round(weekday.amountCents / weekday.days)
  }
  return {
    observedDays: observed.length,
    activeDays,
    noActivityDays: observed.length - activeDays,
    longestNoActivityStreak,
    expenseToDateCents,
    averageDailyCents: observed.length === 0 ? null : Math.round(amountCents / observed.length),
    averageActiveDayCents: activeDays === 0 ? null : Math.round(amountCents / activeDays),
    peakDay,
    leastDay,
    weekdays,
  }
}

/** 剩余日均额度向下取整，估算支出仅使用截至今日的金额。 */
export function budgetPace(
  amountCents: number, spentCents: number, spentToDateCents: number,
  elapsedDays: number, calendarDays: number,
) {
  const remainingDays = Math.max(0, calendarDays - elapsedDays)
  return {
    remainingDailyCents: remainingDays === 0 ? null : Math.floor(Math.max(0, amountCents - spentCents) / remainingDays),
    estimatedMonthCents: elapsedDays === 0 ? null : Math.round(spentToDateCents * calendarDays / elapsedDays),
  }
}

export function formatPercent(value: number, signed = false): string {
  const sign = value < 0 ? '\u2212' : signed && value > 0 ? '+' : ''
  return `${sign}${(Math.abs(value) * 100).toFixed(1)}%`
}
