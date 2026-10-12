/**
 * 连续记账天数。
 *
 * 这一组测试的一半篇幅在钉住一个**决定**，而不是在验证一段逻辑：
 * 「当前连着」只统计当月，不跨月。用户明确选了这条，
 * 代价是每个月开头会少报（9 月连记 20 天、10 月 1 日也记了，
 * 10 月 1 日那一屏显示「当前连着 1 天」）。
 *
 * 所以最后一个用例是**故意断言这个少报**的。谁要把统计改成跨月，
 * 那条用例就会变红 —— 那是让他先来读这段说明，而不是顺手改掉。
 */
import { describe, expect, test } from 'vitest'

import { computeStreaks, type StreakDay } from '../../src/lib/streak'

/**
 * 造一个月。
 *
 * @param total  这个月一共几天
 * @param filled 哪几天记了账
 * @param today  今天是几号；传 null 表示这是一个**已经过完的月份**
 *               （没有今天，也没有未来）
 */
function buildMonth(total: number, filled: number[], today: number | null): StreakDay[] {
  return Array.from({ length: total }, (_, index) => {
    const day = index + 1
    return {
      date: `2026-10-${String(day).padStart(2, '0')}`,
      filled: filled.includes(day),
      isToday: today === day,
      isFuture: today !== null && day > today,
    }
  })
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)

describe('computeStreaks', () => {
  test('整月一天没记 —— 三个数都是 0', () => {
    expect(computeStreaks(buildMonth(31, [], 31))).toEqual({
      recorded: 0,
      current: 0,
      longest: 0,
    })
  })

  test('整月全记 —— 三个数都是当月天数', () => {
    expect(computeStreaks(buildMonth(31, range(1, 31), 31))).toEqual({
      recorded: 31,
      current: 31,
      longest: 31,
    })
  })

  test('月初刚开个头 —— 最长和当前都等于已过天数', () => {
    // 10 月 3 日打开，1/2/3 号都记了，4–31 号还没到
    expect(computeStreaks(buildMonth(31, [1, 2, 3], 3))).toEqual({
      recorded: 3,
      current: 3,
      longest: 3,
    })
  })

  /**
   * ★ 未来的日子不能把「当前连着」打成 0。
   *
   * 这条用例原名叫「未来的日子不算断 —— 最长连击仍是 12 而不是被腰斩」，
   * 而那个理由是我编的：`longest` 根本不受影响，因为未来的日子在月末
   * 是一段后缀。反向验证时把守卫删掉，它依然全绿 —— 才发现的。
   *
   * 真正会坏的是 `current`：它倒着走，未来的空日子排在最前面，
   * 一碰到就 break，于是每天早上打开都看到「当前连着 0 天」。
   * 断言里 `current: 12` 才是抓这个的那一项。
   */
  test('未来的日子不打断当前连着 —— 12 号打开时应为 12 而不是 0', () => {
    expect(computeStreaks(buildMonth(31, range(1, 12), 12))).toEqual({
      recorded: 12,
      current: 12,
      longest: 12,
    })
  })

  test('未来那段里刻意空着的日子，不影响任何数', () => {
    // 1–5 记了，6–12 没记，13–31 还没到。当前连着应为 0（6 号断了）
    expect(computeStreaks(buildMonth(31, [1, 2, 3, 4, 5], 12))).toEqual({
      recorded: 5,
      current: 0,
      longest: 5,
    })
  })

  /**
   * ★ 今天还没记不算断 —— 一天还没过完。
   *
   * 否则每天早上打开都看到「当前连着 0 天」，而昨天明明记了 ——
   * 那个数字会逼用户白天先随便记一笔来「修好」它。
   */
  test('今天还没记不算断 —— 从昨天往回数', () => {
    expect(computeStreaks(buildMonth(31, range(1, 11), 12))).toEqual({
      recorded: 11,
      current: 11,
      longest: 11,
    })
  })

  test('今天和昨天都没记 —— 当前连着归零，但最长记录留着', () => {
    expect(computeStreaks(buildMonth(31, range(1, 10), 12))).toEqual({
      recorded: 10,
      current: 0,
      longest: 10,
    })
  })

  test('今天记了，昨天没记 —— 当前连着从 1 重新开始', () => {
    expect(computeStreaks(buildMonth(31, [1, 2, 12], 12))).toEqual({
      recorded: 3,
      current: 1,
      longest: 2,
    })
  })

  test('中间断一次 —— 最长取断点前后较大的那一段', () => {
    // 1–3 记（3 天），4–9 空，10–14 记（5 天），15–31 空
    expect(computeStreaks(buildMonth(31, [...range(1, 3), ...range(10, 14)], 20))).toEqual({
      recorded: 8,
      current: 0,
      longest: 5,
    })
  })

  test('月末的一段还没结束，最长就取它', () => {
    // 1–2 记（2 天），3–27 空，28–31 记（4 天）
    expect(computeStreaks(buildMonth(31, [1, 2, ...range(28, 31)], 31))).toEqual({
      recorded: 6,
      current: 4,
      longest: 4,
    })
  })

  test('recorded 与 longest 是两件事 —— 记得多不等于连得久', () => {
    // 隔天记一次：16 天有账，但最长只有 1
    const alternate = range(1, 31).filter((day) => day % 2 === 1)
    const result = computeStreaks(buildMonth(31, alternate, 31))
    expect(result.recorded).toBe(16)
    expect(result.longest).toBe(1)
    expect(result.current).toBe(1)
  })

  /**
   * ★ 看历史月份时没有「今天」。
   *
   * 「当前连着」要从**那个月的月末**往回数，而不是从真正的今天往回数。
   * 若实现里去读系统时间找今天，这个用例只有当前恰好是 9 月才会通过。
   */
  test('已经过完的月份 —— 从月末往回数，与真正的今天是几号无关', () => {
    expect(computeStreaks(buildMonth(30, range(25, 30), null))).toEqual({
      recorded: 6,
      current: 6,
      longest: 6,
    })
  })

  test('整月都在未来 —— 什么也不算', () => {
    expect(computeStreaks(buildMonth(31, [], 0))).toEqual({
      recorded: 0,
      current: 0,
      longest: 0,
    })
  })

  test('只有 1 号记了 —— 一个 1 天的最长，不该被当成 0', () => {
    expect(computeStreaks(buildMonth(31, [1], 5))).toEqual({
      recorded: 1,
      current: 0,
      longest: 1,
    })
  })

  /**
   * ★★ 用户明确接受的代价：**每个月开头会少报**。
   *
   * 9 月连着记了 25–30 共 6 天，10 月 1 日也记了。
   * 打开 10 月的流水页，看到的「当前连着」是 **1**，不是 7 ——
   * 因为 9 月的数据根本不在这函数的参数里，函数**不可能**知道它。
   *
   * 这条不是 bug，是口径。而要改成跨月，就需要在上层多打一次接口
   * 去取上个月的数据 —— 那是另一个决定，应当有人明确做出。
   * 这条用例存在的意义就是：改之前先把它弄红，然后来读这段话。
   */
  test('【口径】月初不延续上个月 —— 10 月 1 日记了，当前连着就是 1', () => {
    expect(computeStreaks(buildMonth(31, [1], 1))).toEqual({
      recorded: 1,
      current: 1,
      longest: 1,
    })
  })

  test('【口径】同一天的数列单独看 —— 上个月的连击不会漏进来', () => {
    // 与上一例相同的数据，但「今天」是 2 号且 2 号也记了
    expect(computeStreaks(buildMonth(31, [1, 2], 2))).toEqual({
      recorded: 2,
      current: 2,
      longest: 2,
    })
  })
})
