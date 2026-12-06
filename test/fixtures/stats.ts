import type { BudgetDto, StatsResponse } from '@shared/contracts'
import { buildStats, type StatsGroup } from '../../server/_lib/stats.ts'
import { shiftMonthKey } from '@/lib/date'

export function statsGroup(
  date: string, kind: StatsGroup['kind'], amountCents: number, overrides: Partial<StatsGroup> = {},
): StatsGroup {
  return {
    month: date.slice(0, 7), date, kind, amountCents, count: 1, maximumCents: amountCents,
    categoryId: kind === 'expense' ? 'food' : kind === 'income' ? 'salary' : null,
    categoryName: kind === 'expense' ? '餐饮' : kind === 'income' ? '工资' : null,
    categoryIcon: null,
    smallCents: kind === 'expense' && amountCents <= 2000 ? amountCents : 0,
    ...overrides,
  }
}

export function makeStats(month = '2026-03', months = 6, groups?: StatsGroup[]): StatsResponse {
  return buildStats(groups ?? [
    statsGroup(`${shiftMonthKey(month, -1)}-01`, 'expense', 2000),
    statsGroup(`${month}-01`, 'expense', 1000),
    statsGroup(`${month}-02`, 'expense', 2000),
    statsGroup(`${month}-01`, 'income', 5000),
  ], month, months, '2026-03-15')
}

export function makeBudget(overrides: Partial<BudgetDto> = {}): BudgetDto {
  return {
    id: 'budget', periodMonth: '2026-03-01', categoryId: null, categoryName: null, categoryIcon: null,
    amountCents: 4000, spentCents: 99999, remainingCents: -95999, txnCount: 99, ...overrides,
  }
}
