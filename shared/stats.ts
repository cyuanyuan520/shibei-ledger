import type {
  CategoryChangeDto,
  CategoryShareDto,
  DailyPointDto,
  MonthTotalsDto,
  StatsComparisonDto,
  StatsResponse,
  TrendPointDto,
} from './contracts.ts'
import type { TransactionKind } from './domain.ts'
import { addMonths, elapsedDaysInMonth, monthRange } from './period.ts'

export interface StatsGroup {
  month: string
  date: string
  kind: TransactionKind
  categoryId: string | null
  categoryName: string | null
  categoryIcon: string | null
  amountCents: number
  count: number
  maximumCents: number
  /** 这一组里单笔不超过 20 元的金额合计（非支出组为 0）。 */
  smallCents: number
}

interface Aggregate extends MonthTotalsDto {
  counts: StatsResponse['counts']
  largestExpenseCents: number
  largestIncomeCents: number
  smallExpenseCents: number
}

function totalsOf(groups: StatsGroup[], from: string, to: string): Aggregate {
  const result: Aggregate = {
    expenseCents: 0, incomeCents: 0, balanceCents: 0, count: 0,
    counts: { expense: 0, income: 0, transfer: 0 },
    largestExpenseCents: 0, largestIncomeCents: 0,
    smallExpenseCents: 0,
  }
  for (const group of groups) {
    if (group.date < from || group.date > to) continue
    result.count += group.count
    result.counts[group.kind] += group.count
    if (group.kind === 'expense') {
      result.expenseCents += group.amountCents
      result.smallExpenseCents += group.smallCents
      result.largestExpenseCents = Math.max(result.largestExpenseCents, group.maximumCents)
    } else if (group.kind === 'income') {
      result.incomeCents += group.amountCents
      result.largestIncomeCents = Math.max(result.largestIncomeCents, group.maximumCents)
    }
  }
  result.balanceCents = result.incomeCents - result.expenseCents
  return result
}

function monthTotals(total: Aggregate): MonthTotalsDto {
  return {
    expenseCents: total.expenseCents,
    incomeCents: total.incomeCents,
    balanceCents: total.balanceCents,
    count: total.count,
  }
}

/** 子分类已在查询中归并至一级，无分类记录单独汇总。 */
function sharesOf(
  groups: StatsGroup[], from: string, to: string, kind: 'expense' | 'income', total: number,
): CategoryShareDto[] {
  const byCategory = new Map<string | null, CategoryShareDto>()
  for (const group of groups) {
    if (group.kind !== kind || group.date < from || group.date > to) continue
    const existing = byCategory.get(group.categoryId)
    if (existing) {
      existing.amountCents += group.amountCents
      existing.count += group.count
    } else {
      byCategory.set(group.categoryId, {
        categoryId: group.categoryId,
        name: group.categoryName ?? '未分类',
        icon: group.categoryIcon,
        amountCents: group.amountCents,
        count: group.count,
        share: 0,
      })
    }
  }
  return [...byCategory.values()]
    .map((item) => ({ ...item, share: total > 0 ? item.amountCents / total : 0 }))
    .sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name))
}

function categoryChanges(current: CategoryShareDto[], previous: CategoryShareDto[]): CategoryChangeDto[] {
  const changes = new Map<string | null, CategoryChangeDto>()
  for (const item of previous) {
    changes.set(item.categoryId, {
      categoryId: item.categoryId, name: item.name, currentCents: 0, previousCents: item.amountCents,
    })
  }
  for (const item of current) {
    const existing = changes.get(item.categoryId)
    changes.set(item.categoryId, {
      categoryId: item.categoryId,
      name: item.name,
      currentCents: item.amountCents,
      previousCents: existing?.previousCents ?? 0,
    })
  }
  return [...changes.values()]
    .filter((item) => item.currentCents !== item.previousCents)
    .sort((a, b) =>
      Math.abs(b.currentCents - b.previousCents) - Math.abs(a.currentCents - a.previousCents) ||
      a.name.localeCompare(b.name),
    )
}

function comparisonOf(groups: StatsGroup[], month: string, today: string): StatsComparisonDto | null {
  if (month > today.slice(0, 7)) return null
  const currentRange = monthRange(month)
  const previousRange = monthRange(addMonths(month, -1))
  const isCurrent = month === today.slice(0, 7)
  // 大小月按较短的可比天数截取，避免同期比较多算日期。
  const matchedDays = Math.min(Number(today.slice(8, 10)), Number(previousRange.to.slice(8, 10)))
  const daySuffix = String(matchedDays).padStart(2, '0')
  const currentTo = isCurrent ? `${month}-${daySuffix}` : currentRange.to
  const previousTo = isCurrent ? `${previousRange.from.slice(0, 7)}-${daySuffix}` : previousRange.to
  const current = totalsOf(groups, currentRange.from, currentTo)
  const previous = totalsOf(groups, previousRange.from, previousTo)
  if (previous.counts.expense + previous.counts.income === 0) return null
  return {
    mode: isCurrent ? 'same-period' : 'full-month',
    currentFrom: currentRange.from,
    currentTo,
    previousFrom: previousRange.from,
    previousTo,
    current: monthTotals(current),
    previous: monthTotals(previous),
    expenseChanges: categoryChanges(
      sharesOf(groups, currentRange.from, currentTo, 'expense', current.expenseCents),
      sharesOf(groups, previousRange.from, previousTo, 'expense', previous.expenseCents),
    ),
    incomeChanges: categoryChanges(
      sharesOf(groups, currentRange.from, currentTo, 'income', current.incomeCents),
      sharesOf(groups, previousRange.from, previousTo, 'income', previous.incomeCents),
    ),
  }
}

function fillDays(month: string, groups: StatsGroup[]): DailyPointDto[] {
  const points = new Map<string, DailyPointDto>()
  const dayCount = Number(monthRange(month).to.slice(8, 10))
  for (let day = 1; day <= dayCount; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`
    points.set(date, { date, expenseCents: 0, incomeCents: 0 })
  }
  for (const group of groups) {
    const point = points.get(group.date)
    if (!point) continue
    if (group.kind === 'expense') point.expenseCents += group.amountCents
    if (group.kind === 'income') point.incomeCents += group.amountCents
  }
  return [...points.values()]
}

function fillMonths(start: string, count: number, groups: StatsGroup[]): TrendPointDto[] {
  const points = new Map<string, TrendPointDto>()
  for (let index = 0; index < count; index += 1) {
    const month = addMonths(start, index)
    points.set(month, { month, expenseCents: 0, incomeCents: 0, balanceCents: 0 })
  }
  for (const group of groups) {
    const point = points.get(group.month)
    if (!point) continue
    if (group.kind === 'expense') point.expenseCents += group.amountCents
    if (group.kind === 'income') point.incomeCents += group.amountCents
    point.balanceCents = point.incomeCents - point.expenseCents
  }
  return [...points.values()]
}

/** 月合计包含已记录的未来日期，消费习惯和同期比较另按应用日期截取。 */
export function buildStats(
  groups: StatsGroup[], month: string, months: number, today: string,
): StatsResponse {
  const { from, to } = monthRange(month)
  const totals = totalsOf(groups, from, to)
  const previousMonth = addMonths(month, -1)
  const previousRange = monthRange(previousMonth)
  const previous = totalsOf(groups, previousRange.from, previousRange.to)
  return {
    month, from, to, today,
    totals: monthTotals(totals),
    counts: totals.counts,
    largestExpenseCents: totals.largestExpenseCents,
    largestIncomeCents: totals.largestIncomeCents,
    smallExpenseCents: totals.smallExpenseCents,
    futureRecordCount: groups
      .filter((group) => group.date >= from && group.date <= to && group.date > today)
      .reduce((sum, group) => sum + group.count, 0),
    previous: previous.counts.expense + previous.counts.income > 0
      ? { month: previousMonth, expenseCents: previous.expenseCents, incomeCents: previous.incomeCents, balanceCents: previous.balanceCents }
      : null,
    comparison: comparisonOf(groups, month, today),
    averageDailyExpenseCents: Math.round(totals.expenseCents / Math.max(1, elapsedDaysInMonth(month, today))),
    expenseByCategory: sharesOf(groups, from, to, 'expense', totals.expenseCents),
    incomeByCategory: sharesOf(groups, from, to, 'income', totals.incomeCents),
    daily: fillDays(month, groups),
    monthlyTrend: fillMonths(addMonths(month, -(months - 1)), months, groups),
  }
}

