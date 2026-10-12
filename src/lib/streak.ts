/**
 * 连续记账天数。
 *
 * ── 口径：**只统计当月** ──────────────────────────────────────────────
 *
 * 这是用户明确确认过的决定，不是实现上的将就：
 * 跨月统计要求每次打开流水页都去读上一个月的数据，
 * 而「当前连着」是个顺带看一眼的数 —— 为它多打一次接口不划算。
 *
 * 代价是**每个月开头会少报**：9 月连着记了 20 天、10 月 1 日也记了，
 * 10 月 1 日那一屏会显示「当前连着 1 天」。
 * 用户看过这个代价，选择接受。
 *
 * 所以这个函数存在的另一半意义是：**让「仅当月」成为一个能被测试钉住的
 * 事实，而不是一个散落在组件里的偶然。** 谁要改成跨月，得先删掉
 * 这里和 test/lib/streak.test.ts 里的几行说明。
 *
 * ── 三处容易写错的地方 ────────────────────────────────────────────────
 *
 * 1. **未来的日子会把「当前连着」打成 0。** 10 月 12 日打开、31 天全月，
 *    13–31 日还没到 —— 而它们 `filled: false`。若把它们当成「没记」，
 *    每天早上打开都看到「当前连着 0 天」，而昨天明明记了。
 *    （`longest` 不受影响：未来日子是月末的一段后缀，见 streak.ts 的说明。）
 *
 * 2. **今天还没记不算断。** 一天还没过完。否则每天早上打开都看到
 *    「当前连着 0 天」，而昨天明明记了。
 *
 * 3. **看历史月份时没有「今天」。** 9 月的「当前连着」应当从 9 月 30 日
 *    往回数，而不是从真正的今天往回数 —— 后者会得出 0。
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
   * ★ 这里**不需要**判断 isFuture，而这不是疏忽。
   *
   * 我最初在这里写了一行 `else if (!day.isFuture) run = 0`，
   * 理由写在注释里：「否则最长连击会在每个月 13 号被腰斩」。
   * 反向验证时把那行删掉，测试**全绿** —— 于是发现那句理由是错的。
   *
   * 未来的日子在月末是一段**后缀**，而 longest 取的是运行中的最大值，
   * 在后缀上清零不会改变已经算出的最大值。
   * 真正需要那个判断的是下面的 current 循环 —— 它是**倒着走**的，
   * 未来的日子排在最前面。
   */

  // 当前连击：从最后一个「已经发生」的日子往回数。
  let current = 0
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const day = days[i]!
    // 这一行不能省：倒着走时未来的日子排在最前面，
    // 而它们 `filled: false` —— 当成断的话每天早上都会看到「当前连着 0 天」。
    if (day.isFuture) continue
    if (day.filled) current += 1
    else if (day.isToday) continue
    else break
  }

  return { longest, current, recorded: days.filter((d) => d.filled).length }
}
