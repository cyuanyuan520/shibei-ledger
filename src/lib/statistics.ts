import type { DailyPointDto } from '@shared/contracts'

export type StatsSide = 'expense' | 'income'

export function sideAmount(point: { expenseCents: number; incomeCents: number }, side: StatsSide): number {
  return side === 'expense' ? point.expenseCents : point.incomeCents
}

/** 未来日期不计入已过天数与日均；最高日只认有金额的日期。 */
export function analyzeDays(daily: DailyPointDto[], side: StatsSide, today: string) {
  const observed = daily.filter((day) => day.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  let activeDays = 0
  let amountCents = 0
  let peakDay: { date: string; value: number } | null = null
  for (const day of observed) {
    const value = sideAmount(day, side)
    amountCents += value
    if (value > 0) {
      activeDays += 1
      if (peakDay === null || value > peakDay.value) peakDay = { date: day.date, value }
    }
  }
  return {
    observedDays: observed.length,
    activeDays,
    averageDailyCents: observed.length === 0 ? null : Math.round(amountCents / observed.length),
    peakDay,
  }
}

export function formatPercent(value: number, signed = false): string {
  const sign = value < 0 ? '\u2212' : signed && value > 0 ? '+' : ''
  return `${sign}${(Math.abs(value) * 100).toFixed(1)}%`
}
