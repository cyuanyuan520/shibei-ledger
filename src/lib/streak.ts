/** 连续记账天数仅统计当月，不跨月累计。 */

/** 算连续天数需要的每一天的信息 */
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
  /** 从今天或昨天往回数的连续天数，不跨月 */
  current: number
  /** 当月最长的连续天数 */
  longest: number
}

/** 输入须包含当月全部连续日期，按日期升序排列。 */
export function computeStreaks(days: readonly StreakDay[]): Streaks {
  let longest = 0
  let run = 0

  // 未来日子是月末的一段后缀，清零不改变已经跑出的最大值，所以这里不必判断 isFuture。
  for (const day of days) {
    if (day.filled) {
      run += 1
      longest = Math.max(longest, run)
    } else {
      run = 0
    }
  }

  let current = 0
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const day = days[i]!
    // 倒着走时未来日子排在最前面，它们 filled 为 false，不能当成断。
    if (day.isFuture) continue
    if (day.filled) current += 1
    // 今天还没过完，不算断。
    else if (day.isToday) continue
    else break
  }

  return { longest, current, recorded: days.filter((d) => d.filled).length }
}
