/** 当月记账日期与日历布局计算，周一为每周首日。 */
import { daysInMonth } from './date'
import type { StreakDay } from './streak'

/** 当月的日历格。 */
export interface CoverageDay extends StreakDay {
  /** 几号 */
  day: number
  /** 这一天之前要空几格才能让第 1 天落在正确的星期上（周一为一周之首） */
  leading: number
}

/** 将周日为零的星期编号转换为周一为首的日历偏移。 */
export function leadingBlanks(yearPart: number, monthPart: number): number {
  const firstWeekday = new Date(Date.UTC(yearPart, monthPart - 1, 1)).getUTCDay()
  return (firstWeekday + 6) % 7
}

/**
 * @param month         YYYY-MM
 * @param recordedDates 当月有记账的那些日期（YYYY-MM-DD），可以含当月之外的
 * @param todayKey      今天（YYYY-MM-DD）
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

/** 七列日历数组，首尾空位用 null 补齐。 */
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

/** 列表不完整时显示已加载天数与条数，避免当作整月统计。 */
export function rollMetaText(input: RollSummaryInput): string | null {
  if (input.totalCount === 0) return null

  const dayPart = input.hasMore
    ? `已加载 ${input.dayCount} 天`
    : `${input.dayCount} 天有记录`

  const parts = [dayPart, `共 ${input.totalCount} 笔`]
  if (input.hasMore) parts.push(`当前显示最近 ${input.limit} 笔`)
  return parts.join(' · ')
}
