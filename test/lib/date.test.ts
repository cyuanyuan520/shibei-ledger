/**
 * 日期。
 *
 * 记账里日期的每一个错误都是「差一天」，而差一天的账在月末、年初、
 * 跨时区部署时才会暴露 —— 那正是最难排查的一类。
 *
 * 这一块此前完全没有测试覆盖。
 */
import { describe, expect, test } from 'vitest'
import {
  dayOfDateKey,
  friendlyDateKey,
  monthKeyLabel,
  monthName,
  shiftDateKey,
  shiftMonthKey,
  toDateKey,
  toMonthKey,
  weekdayOfDateKey,
} from '@/lib/date'

describe('toDateKey', () => {
  test('按本地时区切日，绝不用 toISOString', () => {
    // toISOString 按 UTC 切日。在 UTC+8 的机器上，
    // new Date(2026, 9, 14, 0, 30)（本地凌晨）用 toISOString 会变成 10-13 ——
    // 用户半夜记的一笔会跑到前一天去。
    //
    // 这里用「本地时刻构造的 Date」来验，因为那才是真实来源
    // （Date.now() / 用户选择）。断言的是组件之间的一致性，不是某个时区。
    const localMidnight = new Date(2026, 9, 14, 0, 30, 0)
    expect(toDateKey(localMidnight)).toBe('2026-10-14')

    const localLate = new Date(2026, 9, 14, 23, 59, 59)
    expect(toDateKey(localLate)).toBe('2026-10-14')
  })

  test('月份与日补零', () => {
    expect(toDateKey(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(toDateKey(new Date(2026, 11, 31))).toBe('2026-12-31')
  })

  test('toMonthKey 取前七位', () => {
    expect(toMonthKey(new Date(2026, 9, 14))).toBe('2026-10')
    expect(toMonthKey(new Date(2026, 0, 1))).toBe('2026-01')
  })
})

describe('shiftDateKey', () => {
  test('普通加减', () => {
    expect(shiftDateKey('2026-10-14', 1)).toBe('2026-10-15')
    expect(shiftDateKey('2026-10-14', -1)).toBe('2026-10-13')
  })

  test('跨月', () => {
    expect(shiftDateKey('2026-10-31', 1)).toBe('2026-11-01')
    expect(shiftDateKey('2026-11-01', -1)).toBe('2026-10-31')
  })

  test('跨年', () => {
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDateKey('2027-01-01', -1)).toBe('2026-12-31')
  })

  test('闰年二月', () => {
    // 2028 是闰年。这里用 Date 的日期溢出行为而不是自己算月份长度，
    // 所以闰年不需要特判 —— 但要有测试证明它确实对。
    expect(shiftDateKey('2028-02-28', 1)).toBe('2028-02-29')
    expect(shiftDateKey('2028-02-29', 1)).toBe('2028-03-01')
    expect(shiftDateKey('2026-02-28', 1)).toBe('2026-03-01')
  })

  test('前后七天与跨月一致', () => {
    expect(shiftDateKey('2026-03-05', -7)).toBe('2026-02-26')
  })
})

describe('shiftMonthKey', () => {
  test('普通加减', () => {
    expect(shiftMonthKey('2026-10', -1)).toBe('2026-09')
    expect(shiftMonthKey('2026-10', 1)).toBe('2026-11')
  })

  test('跨年', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12')
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01')
  })

  test('跨多年', () => {
    expect(shiftMonthKey('2026-06', -18)).toBe('2024-12')
    expect(shiftMonthKey('2026-06', 18)).toBe('2027-12')
  })

  test('31 号不会让月份漂移', () => {
    // 用 new Date(2026, 0, 31) 然后 setMonth 会因为 2 月没有 31 号
    // 而滚到 3 月 —— 实现里固定用 1 号就是为了避开这件事。
    expect(shiftMonthKey('2026-03', -1)).toBe('2026-02')
    expect(shiftMonthKey('2026-01', 1)).toBe('2026-02')
  })
})

describe('friendlyDateKey', () => {
  const reference = new Date(2026, 9, 14, 10, 0, 0)

  test('今天与昨天用词，而不是相对天数', () => {
    expect(friendlyDateKey('2026-10-14', reference)).toBe('今天')
    expect(friendlyDateKey('2026-10-13', reference)).toBe('昨天')
  })

  test('其它日期给出「几月几日 周几」', () => {
    // 刻意不做「3 天前」：记账时人回想的是「上周五那顿饭」，
    // 而不是「7 天前」——后者还要在脑子里做一次减法。
    expect(friendlyDateKey('2026-10-11', reference)).toBe('10月11日 周日')
    expect(friendlyDateKey('2026-10-09', reference)).toBe('10月9日 周五')
  })

  test('跨月的今天/昨天仍然正确', () => {
    const firstOfMonth = new Date(2026, 10, 1, 9, 0, 0)
    expect(friendlyDateKey('2026-11-01', firstOfMonth)).toBe('今天')
    expect(friendlyDateKey('2026-10-31', firstOfMonth)).toBe('昨天')
  })

  test('不补零 —— 账簿里不留无意义的零', () => {
    expect(friendlyDateKey('2026-01-05', reference)).toBe('1月5日 周一')
  })
})

describe('账簿抬头用的短标签', () => {
  test('monthName 用中文数字', () => {
    expect(monthName(1)).toBe('一月')
    expect(monthName(10)).toBe('十月')
    expect(monthName(12)).toBe('十二月')
  })

  test('monthKeyLabel 从键取月份', () => {
    expect(monthKeyLabel('2026-08')).toBe('八月')
    expect(monthKeyLabel('2026-01')).toBe('一月')
  })

  test('dayOfDateKey 不补零', () => {
    expect(dayOfDateKey('2026-10-14')).toBe('14')
    expect(dayOfDateKey('2026-10-01')).toBe('1')
  })

  test('weekdayOfDateKey', () => {
    expect(weekdayOfDateKey('2026-10-14')).toBe('三')
    expect(weekdayOfDateKey('2026-10-11')).toBe('日')
  })
})
