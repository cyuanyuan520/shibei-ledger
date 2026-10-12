/**
 * 记账覆盖：当月每一天一格，带星期对齐。
 *
 * 这是**两个数的共同来源** —— 卷头条的细条、日历索引的格子、
 * 以及「当前连着 N 天」。它们必须一致，所以计算放在这里。
 */
import { daysInMonth } from './date'
import type { StreakDay } from './streak'

/** 当月的日历格。 */
export interface CoverageDay extends StreakDay {
  /** 几号 */
  day: number
  /** 这一天之前要空几格才能让第 1 天落在正确的星期上（周一为一周之首） */
  leading: number
}

/**
 * 周一为一周之首。
 *
 * JS 的 `getUTCDay()` 是 0=周日，中文日历从「一」开始。
 * 漏掉这个换算的话整月格子向右偏一天，而每格仍标着正确的日期。
 */
export function leadingBlanks(yearPart: number, monthPart: number): number {
  const firstWeekday = new Date(Date.UTC(yearPart, monthPart - 1, 1)).getUTCDay()
  return (firstWeekday + 6) % 7
}

/**
 * @param month         `YYYY-MM`
 * @param recordedDates 当月有记账的那些日期（`YYYY-MM-DD`），可以含当月之外的
 * @param todayKey      今天（`YYYY-MM-DD`）
 */
export function buildCoverage(
  month: string,
  recordedDates: Iterable<string>,
  todayKey: string,
): CoverageDay[] {
  const recorded = new Set(recordedDates)
  const [yearPart, monthPart] = month.split('-').map(Number) as [number, number]
  const count = daysInMonth(yearPart, monthPart)
  const leading = leadingBlanks(yearPart, monthPart)

  return Array.from({ length: count }, (_, index) => {
    const day = index + 1
    const date = `${month}-${String(day).padStart(2, '0')}`
    return {
      day,
      date,
      filled: recorded.has(date),
      isToday: date === todayKey,
      // 未来的日子用最淡的格：它们既没被漏记，也还没到
      isFuture: date > todayKey,
      leading: index === 0 ? leading : 0,
    }
  })
}

/**
 * 铺平成 7 列的格子数组：第 1 天之前的位置用 `null` 占位，末尾也补满整周。
 *
 * 不在模板里用 grid-column span 做偏移：那会让「每格都是一个按钮」
 * 这件事变得不整齐，而下一行的第 1 格又要重新对齐。
 */
export function flattenToWeeks(days: readonly CoverageDay[]): Array<CoverageDay | null> {
  if (days.length === 0) return []
  const cells: Array<CoverageDay | null> = Array.from({ length: days[0]!.leading }, () => null)
  for (const day of days) cells.push(day)
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

/** 卷头条右侧那一句。只需要这几个字段，所以不依赖 DTO 类型。 */
export interface RollSummaryInput {
  /** 已加载到的天数 */
  dayCount: number
  /** 当月总笔数（服务端给的，不受 limit 影响） */
  totalCount: number
  /** 是否还有没取回来的流水 */
  hasMore: boolean
  /** 本次取回的上限 */
  limit: number
}

/**
 * 卷头条右侧：「10 天有记录 · 共 31 笔」。
 *
 * 截断时必须改口：`limit` 按日期倒序截断，所以「已加载到的天数」只是
 * 当月的一部分，而这句连同覆盖细条是用来回答「我漏记了哪几天」的 ——
 * 截断时它们会把窗口外的日子画成「没记」。
 * 所以截断时把「天数」改成「已加载」，并加一句说明。
 */
export function rollMetaText(input: RollSummaryInput): string | null {
  if (input.totalCount === 0) return null

  const dayPart = input.hasMore
    ? `已加载 ${input.dayCount} 天`
    : `${input.dayCount} 天有记录`

  const parts = [dayPart, `共 ${input.totalCount} 笔`]
  if (input.hasMore) parts.push(`当前显示最近 ${input.limit} 笔`)
  return parts.join(' · ')
}
