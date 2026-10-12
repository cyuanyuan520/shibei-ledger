/**
 * 连续记账天数，只统计当月。
 *
 * 跨月要每次打开都读上一个月的数据，而这是个顺带看一眼的数，不值得为它多打一次接口。
 * 代价是每月开头会少报。
 */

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

/**
 * @param days 当月每一天，按日期升序，且必须是整月连续的。
 *   缺一天就会被当成那天没记，而缺的那天可能恰恰是记了的。
 */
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
