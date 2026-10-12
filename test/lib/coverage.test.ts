/**
 * 记账覆盖（日历格）。
 *
 * ★ 这一组测试的每一行都对应一个**不会报错的错**。
 *
 * 日历是最不会喊疼的组件：日子少一格、整月偏一天、今天标在昨天上 ——
 * 界面照常渲染，每格还都标着正确的日期。用户只会觉得「好像有点不对」，
 * 而不会报 bug。所以这里要钉的是**位置**，不是数值。
 *
 * Oracle 复查时把 `isFuture` 恒置为 false、把 `leading` 恒置为 0，
 * 142 项测试全绿 —— 也就是说这两件事此前完全没有钉子。
 */
import { describe, expect, test } from 'vitest'

import { buildCoverage, flattenToWeeks, leadingBlanks, rollMetaText } from '../../src/lib/coverage'

const dates = (list: string[]) => list

describe('leadingBlanks —— 周一为一周之首', () => {
  test('2026-06 从周一开始 → 前面不空格', () => {
    // 2026-06-01 是星期一
    expect(leadingBlanks(2026, 6)).toBe(0)
  })

  test('2026-02 从周日开始 → 前面空 6 格（不是 0）', () => {
    // 2026-02-01 是星期日。JS 的 getUTCDay() 给 0，而中文日历里周日排最后。
    // 漏掉这个换算的话，整月的格子会向左偏一天 —— 而每格仍标着正确的日期。
    expect(leadingBlanks(2026, 2)).toBe(6)
  })

  test('周日在前、周一在后的月份都算对', () => {
    for (let month = 1; month <= 12; month += 1) {
      const value = leadingBlanks(2026, month)
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(6)
      // 与 JS 自己的换算交叉核对：0=周日 → 6，1=周一 → 0
      const jsDay = new Date(Date.UTC(2026, month - 1, 1)).getUTCDay()
      expect(value).toBe((jsDay + 6) % 7)
    }
  })
})

describe('buildCoverage', () => {
  test('当月天数：2 月平年 28 天、闰年 29 天', () => {
    expect(buildCoverage('2026-02', [], '2026-02-01')).toHaveLength(28)
    expect(buildCoverage('2028-02', [], '2028-02-01')).toHaveLength(29)
    expect(buildCoverage('2026-04', [], '2026-04-01')).toHaveLength(30)
    expect(buildCoverage('2026-01', [], '2026-01-01')).toHaveLength(31)
  })

  test('每格的日期与「几号」一致', () => {
    const days = buildCoverage('2026-10', [], '2026-10-12')
    expect(days[0]).toMatchObject({ day: 1, date: '2026-10-01' })
    expect(days[30]).toMatchObject({ day: 31, date: '2026-10-31' })
  })

  test('只有第 1 格带 leading，其余为 0', () => {
    const days = buildCoverage('2026-02', [], '2026-02-15')
    expect(days[0]!.leading).toBe(6)
    for (const day of days.slice(1)) expect(day.leading).toBe(0)
  })

  test('有记账的日子标成 filled —— 日期串由参数给，不靠推算', () => {
    const days = buildCoverage('2026-10', dates(['2026-10-03', '2026-10-12']), '2026-10-12')
    const filled = days.filter((day) => day.filled).map((day) => day.day)
    expect(filled).toEqual([3, 12])
  })

  test('当月之外的日期混进来也不会误标', () => {
    const days = buildCoverage('2026-10', dates(['2026-09-30', '2026-11-01']), '2026-10-12')
    expect(days.filter((day) => day.filled)).toEqual([])
  })

  test('今天只有一个，且标在正确的那一天', () => {
    const days = buildCoverage('2026-10', [], '2026-10-12')
    const today = days.filter((day) => day.isToday)
    expect(today).toHaveLength(1)
    expect(today[0]!.day).toBe(12)
  })

  test('今天之后的都是未来，之前都不是', () => {
    const days = buildCoverage('2026-10', [], '2026-10-12')
    const future = days.filter((day) => day.isFuture).map((day) => day.day)
    expect(future).toEqual(Array.from({ length: 19 }, (_, i) => 13 + i))
  })

  test('今天既不是未来、也不是过去 —— 它单独一档', () => {
    const today = buildCoverage('2026-10', [], '2026-10-12').find((day) => day.isToday)!
    expect(today.isFuture).toBe(false)
    expect(today.filled).toBe(false)
  })

  /**
   * ★ 看历史月份时没有「今天」，也没有「未来」。
   *
   * 这一条要是错了，翻回去看 9 月时日历还会把 9 月的后半段画成浅灰
   * （「还没到」），而它早就过完了 —— 用户会以为那些天他没记。
   */
  test('已经过完的月份：没有未来，也没有今天', () => {
    const days = buildCoverage('2026-09', [], '2026-10-12')
    expect(days.some((day) => day.isFuture)).toBe(false)
    expect(days.some((day) => day.isToday)).toBe(false)
  })

  test('还没到的月份：整月都是未来', () => {
    const days = buildCoverage('2026-12', [], '2026-10-12')
    expect(days.every((day) => day.isFuture)).toBe(true)
    expect(days.some((day) => day.isToday)).toBe(false)
  })

  /** 日期是字符串比较 —— 必须逐段补零，否则 '2026-10-9' > '2026-10-10' 会成立 */
  test('日期补零：9 号与 10 号的先后不能颠倒', () => {
    const days = buildCoverage('2026-10', [], '2026-10-09')
    const nine = days.find((day) => day.day === 9)!
    const ten = days.find((day) => day.day === 10)!
    expect(nine.isToday).toBe(true)
    expect(nine.isFuture).toBe(false)
    expect(ten.isFuture).toBe(true)
    expect(nine.date).toBe('2026-10-09')
  })
})

describe('flattenToWeeks', () => {
  test('空输入给空数组', () => {
    expect(flattenToWeeks([])).toEqual([])
  })

  test('总格数一定是 7 的整数倍', () => {
    for (const month of ['2026-01', '2026-02', '2026-06', '2026-11']) {
      const cells = flattenToWeeks(buildCoverage(month, [], '2026-10-12'))
      expect(cells.length % 7).toBe(0)
    }
  })

  test('开头的占位数量等于 leading，且占位是 null', () => {
    const cells = flattenToWeeks(buildCoverage('2026-02', [], '2026-02-15'))
    // 2026-02-01 是周日 → 前面 6 格占位
    expect(cells.slice(0, 6)).toEqual([null, null, null, null, null, null])
    expect(cells[6]!.day).toBe(1)
  })

  test('第 1 天落在正确的列上 —— 把整月摊成周来看', () => {
    // 2026-06-01 是周一 → 第 1 天就该在第 0 列
    const cells = flattenToWeeks(buildCoverage('2026-06', [], '2026-10-12'))
    expect(cells[0]!.day).toBe(1)

    // 2026-02-01 是周日 → 第 1 天在第 6 列
    const feb = flattenToWeeks(buildCoverage('2026-02', [], '2026-10-12'))
    expect(feb[5]).toBeNull()
    expect(feb[6]!.day).toBe(1)
  })

  test('末尾补满整周，且补的也是 null', () => {
    // 2026-06：1 号是周一，30 天 → 30 格恰好排满 4 周零 2 天，需补 5 格
    const cells = flattenToWeeks(buildCoverage('2026-06', [], '2026-10-12'))
    expect(cells.length).toBe(35)
    expect(cells.slice(30)).toEqual([null, null, null, null, null])
  })
})

/**
 * 卷头条那一句话。
 *
 * ★ 截断时必须改口。
 *
 * 这句话连同下面的覆盖细条，是用来回答「**我漏记了哪几天**」的。
 * 而 `limit` 按日期倒序截断，所以窗口外的日子会被画成「没记」。
 *
 * 一个月超过 1000 笔才会遇到，所以几乎没人能碰到；
 * 而碰到的人正好是把账记得最勤的那个 —— 他看到「2 天有记录」
 * 会以为自己漏了 29 天。
 */
describe('rollMetaText', () => {
  test('没有流水时不给句子', () => {
    expect(rollMetaText({ dayCount: 0, totalCount: 0, hasMore: false, limit: 1000 })).toBeNull()
  })

  test('全部取回时说的是当月的事实', () => {
    expect(rollMetaText({ dayCount: 10, totalCount: 31, hasMore: false, limit: 1000 })).toBe(
      '10 天有记录 · 共 31 笔',
    )
  })

  test('截断时不说「N 天有记录」，改说「已加载 N 天」', () => {
    const text = rollMetaText({ dayCount: 2, totalCount: 1200, hasMore: true, limit: 1000 })
    expect(text).toBe('已加载 2 天 · 共 1200 笔 · 当前显示最近 1000 笔')
    expect(text).not.toContain('天有记录')
  })

  test('截断时也仍然给出当月总笔数 —— 那个数不受 limit 影响', () => {
    const text = rollMetaText({ dayCount: 2, totalCount: 1200, hasMore: true, limit: 1000 })!
    expect(text).toContain('1200')
  })
})
