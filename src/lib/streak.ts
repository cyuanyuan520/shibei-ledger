/**
 * 连续记账天数。
 *
 * 口径：**只统计当月**。跨月需要每次打开流水页都去读上一个月的数据，
 * 而「当前连着」是个顺带看一眼的数，不值得多打一次接口。
 * 代价是每月开头会少报：9 月连记 20 天、10 月 1 日也记了，
 * 10 月 1 日那一屏会显示「当前连着 1 天」。这是产品决定。
 *
 * 三处容易写错：
 *   1. 未来的日子 `filled` 为 false，但它们不是「没记」——
 *      当成断的话，每天早上打开都会看到「当前连着 0 天」。
 *   2. 今天还没记不算断，一天还没过完。
 *   3. 看历史月份时没有「今天」，当前连击要从当月最后一天往回数。
 */

/** 算连续天数需要的每一天的信息。与 `CoverageDay` 的前几个字段一致。 */
export interface StreakDay {
  /** YYYY-MM-DD */
  date: string
  /** 那天有记账 */
  filled: boolean
  /** 那天是今天 */
  isToday: boolean
  /** 那天还没到 */
  isFuture: boolean
}

export interface Streaks {
  /** 当月有记账的天数 */
  recorded: number
  /** 从今天（或昨天）往回数的连续天数，**不跨月** */
  current: number
  /** 当月最长的连续天数 */
  longest: number
}

/**
 * @param days 当月每一天，按日期升序。必须是**整月**且**连续**的 ——
 *   缺一天就会把它当成「没记」，而缺的那天可能恰恰是记了的。
 */
export function computeStreaks(days: readonly StreakDay[]): Streaks {
  let longest = 0
  let run = 0

  for (const day of days) {
    if (day.filled) {
      run += 1
      longest = Math.max(longest, run)
    } else {
      run = 0
    }
  }

  /*
   * longest 的循环里不需要判断 isFuture：未来的日子在月末是一段**后缀**，
   * 在后缀上清零不会改变已经算出的最大值。
   */
  let current = 0
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const day = days[i]!
    // 倒着走时未来的日子排在最前面，它们 filled 为 false，不能当成断。
    if (day.isFuture) continue
    if (day.filled) current += 1
    else if (day.isToday) continue
    else break
  }

  return { longest, current, recorded: days.filter((d) => d.filled).length }
}
