/**
 * 记账覆盖：当月每一天一格，带星期对齐。
 *
 * 抽成纯函数而不是留在组件里，是因为它是**两个数的共同来源**：
 * 卷头条的细条、日历索引的格子、以及「当前连着 1 天」。
 * 它算错的时候，那三处会一起错 —— 而错法是安静的：
 * 日子少一格、星期整体偏一天、今天标在昨天上，界面上都不会报错。
 *
 * `src/lib/streak.ts` 里那句「两处实现迟早不一致」在这里同样成立，
 * 只不过这一次要防的不是两份实现，而是**一份再也不能被测试的执行环境**：
 * 它原先写在 `computed` 里，而 `LedgerView.vue` 没有任何测试。
 * 实测把 `isFuture` 恒置为 false、把 `leading` 恒置为 0，142 项测试全绿。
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
 * JS 的 `getUTCDay()` 是 0=周日，而中文日历从「一」开始 ——
 * 这个换算只差一个数，但如果漏掉，整月的格子都向右偏一天，
 * 而每一格仍然标着正确的日期：**看起来完全正常。**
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
 * 不靠 CSS 的 grid-column span 去偏移首行 —— 用 `v-for` 插一个跨列的元素会让
 * 「每格都是一个按钮」这件事变得不整齐，而下一行的第 1 格又要重新对齐。
 * 在数据里补 `null` 是一次性的，模板里只管渲染。
 */
export function flattenToWeeks(days: readonly CoverageDay[]): Array<CoverageDay | null> {
  if (days.length === 0) return []
  const cells: Array<CoverageDay | null> = Array.from({ length: days[0]!.leading }, () => null)
  for (const day of days) cells.push(day)
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}
