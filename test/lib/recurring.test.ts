/**
 * 周期记账的日期推算。
 *
 * 这一组测试针对的是整段代码里最容易写错、也最难发现的那类 bug：
 * **日期看起来都合理，只是全部错了。**
 *
 * 具体说，如果补生成的日期是从「上一次生成的那天」往后加一个月，
 * 那么「每月 31 号」的规则会变成：
 *
 *   1 月 31 日 → 2 月 28 日（截断）→ 3 月 28 日 → 4 月 28 日 → …
 *
 * 每一步都「只差三天」，都在合理范围内，界面上不会有任何异常，
 * 而账本从此每个月都记在 28 号。这种错只会在几个月后被人偶然发现。
 *
 * 所以下面的测试里有整整一节专门钉住「锚点不漂移」。
 */
import { describe, expect, it } from 'vitest'
import {
  nextOccurrenceAfter,
  occurrences,
  planFor,
  type RecurringRuleShape,
} from '../../api/_lib/recurring.ts'

function rule(overrides: Partial<RecurringRuleShape> = {}): RecurringRuleShape {
  return {
    id: 'r1',
    kind: 'expense',
    amountCents: 1000,
    categoryId: null,
    accountId: null,
    toAccountId: null,
    note: '',
    frequency: 'monthly',
    intervalCount: 1,
    dayOfMonth: 1,
    dayOfWeek: null,
    startsOn: '2026-01-01',
    endsOn: null,
    lastGeneratedOn: null,
    isActive: true,
    ...overrides,
  }
}

describe('occurrences —— 锚点不漂移', () => {
  it('每月 31 号：2 月截断后，3 月必须回到 31 号', () => {
    const dates = occurrences(
      rule({ dayOfMonth: 31, startsOn: '2026-01-31' }),
      '2026-05-31',
    )

    expect(dates).toEqual([
      '2026-01-31',
      '2026-02-28', // 2026 不是闰年，取月末
      '2026-03-31', // ★ 关键：不是 03-28。从锚点月份推算才对
      '2026-04-30',
      '2026-05-31',
    ])
  })

  it('闰年 2 月取 29 日', () => {
    const dates = occurrences(rule({ dayOfMonth: 31, startsOn: '2028-01-31' }), '2028-03-31')
    expect(dates).toEqual(['2028-01-31', '2028-02-29', '2028-03-31'])
  })

  it('隔月（intervalCount = 2）只落在 1/3/5 月', () => {
    const dates = occurrences(
      rule({ dayOfMonth: 15, intervalCount: 2, startsOn: '2026-01-15' }),
      '2026-06-30',
    )
    expect(dates).toEqual(['2026-01-15', '2026-03-15', '2026-05-15'])
  })

  it('隔月的锚点是月份，不是「上次那天再往后两个月」', () => {
    // 1 月 31 日起、每两个月一次 → 3 月 31 日（不是 3 月 28 日）
    const dates = occurrences(
      rule({ dayOfMonth: 31, intervalCount: 2, startsOn: '2026-01-31' }),
      '2026-06-30',
    )
    expect(dates).toEqual(['2026-01-31', '2026-03-31', '2026-05-31'])
  })

  it('规则生效日之前的那个月不补', () => {
    // 10 月 15 日建的「每月 1 号」：不该凭空补出 10 月 1 日
    const dates = occurrences(
      rule({ dayOfMonth: 1, startsOn: '2026-10-15' }),
      '2026-12-31',
    )
    expect(dates).toEqual(['2026-11-01', '2026-12-01'])
  })
})

describe('occurrences —— 其它频率', () => {
  it('每 2 天', () => {
    expect(occurrences(rule({ frequency: 'daily', intervalCount: 2, startsOn: '2026-03-01' }), '2026-03-07')).toEqual([
      '2026-03-01',
      '2026-03-03',
      '2026-03-05',
      '2026-03-07',
    ])
  })

  it('每周三 —— 从生效日当天或之后的第一个周三起算', () => {
    // 2026-03-02 是周一，第一个周三是 03-04
    const dates = occurrences(
      rule({ frequency: 'weekly', dayOfWeek: 3, dayOfMonth: null, startsOn: '2026-03-02' }),
      '2026-03-25',
    )
    expect(dates).toEqual(['2026-03-04', '2026-03-11', '2026-03-18', '2026-03-25'])
  })

  it('每两周', () => {
    const dates = occurrences(
      rule({ frequency: 'weekly', dayOfWeek: 1, dayOfMonth: null, intervalCount: 2, startsOn: '2026-03-02' }),
      '2026-04-01',
    )
    // 03-02 本身就是周一 → 它是第一次；之后每 14 天
    expect(dates).toEqual(['2026-03-02', '2026-03-16', '2026-03-30'])
  })

  it('每年 —— 2 月 29 日在平年落到 2 月 28 日', () => {
    const dates = occurrences(rule({ frequency: 'yearly', dayOfMonth: null, startsOn: '2024-02-29' }), '2027-12-31')
    expect(dates).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28'])
  })

  it('结束日期之后的日期一个都不生成', () => {
    const dates = occurrences(rule({ dayOfMonth: 1, startsOn: '2026-01-01', endsOn: '2026-03-15' }), '2026-12-31')
    expect(dates).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  it('★ 调用方忘了收敛窗口也不会越过 endsOn', () => {
    // occurrences 自己再兜一次 endsOn。
    // 现在没有调用方会犯这个错，而这个断言是给将来的调用方看的 ——
    // 它挡的是「账目落在用户说了不要的那段时间里」这种静默的错。
    const dates = occurrences(
      rule({ frequency: 'daily', dayOfMonth: null, startsOn: '2026-01-01', endsOn: '2026-01-03' }),
      '2026-12-31',
    )
    expect(dates).toEqual(['2026-01-01', '2026-01-02', '2026-01-03'])
  })

  it('还没生效时返回空数组，而不是报错', () => {
    expect(occurrences(rule({ startsOn: '2026-12-01' }), '2026-10-31')).toEqual([])
  })
})

describe('planFor —— 水位线', () => {
  const today = '2026-10-11'

  it('首次运行：水位线推到今天', () => {
    const plan = planFor(rule({ dayOfMonth: 1, startsOn: '2026-08-01' }), today)
    expect(plan?.dates).toEqual(['2026-08-01', '2026-09-01', '2026-10-01'])
    expect(plan?.watermark).toBe(today)
  })

  it('今天已经处理过时返回 null（不再重复跑）', () => {
    const plan = planFor(rule({ dayOfMonth: 1, startsOn: '2026-08-01', lastGeneratedOn: today }), today)
    expect(plan).toBeNull()
  })

  it('水位线之后的才补', () => {
    const plan = planFor(
      rule({ dayOfMonth: 1, startsOn: '2026-08-01', lastGeneratedOn: '2026-09-01' }),
      today,
    )
    expect(plan?.dates).toEqual(['2026-10-01'])
  })

  it('已达 endsOn：停用，且水位线停在 endsOn 而不是今天', () => {
    const plan = planFor(rule({ dayOfMonth: 1, startsOn: '2026-01-01', endsOn: '2026-05-01' }), today)
    expect(plan?.dates).toEqual([
      '2026-01-01',
      '2026-02-01',
      '2026-03-01',
      '2026-04-01',
      '2026-05-01',
    ])
    expect(plan?.watermark).toBe('2026-05-01')
    expect(plan?.finished).toBe(true)
  })

  it('endsOn 还没到就不能停用', () => {
    const plan = planFor(rule({ dayOfMonth: 1, startsOn: '2026-10-01', endsOn: '2026-12-01' }), today)
    expect(plan?.finished).toBe(false)
  })

  it('★ 被额度截断时水位线只推到确实写进去的那一天', () => {
    // 每天一次、从 2024-01-01 起、2026-10-11 才第一次打开：
    // 待生成的超过额度，必须分批，而且不能把水位线推到底。
    const plan = planFor(
      rule({ frequency: 'daily', dayOfMonth: null, startsOn: '2024-01-01' }),
      today,
    )

    // 默认额度是单次请求的上限（见 MAX_ROWS_PER_RUN 的说明）
    expect(plan?.dates.length).toBe(800)
    expect(plan?.dates[0]).toBe('2024-01-01')
    // 推到 ceiling 就等于把没写进去的那批账永久丢掉 —— 这个断言就是钉住这件事
    expect(plan?.watermark).toBe(plan?.dates.at(-1))
    expect(plan?.watermark).not.toBe(today)
    expect(plan?.finished).toBe(false)
  })

  it('★ total 是**这条规则一共**欠多少，不是本次写多少', () => {
    // 调用方靠 dates.length < total 判断「被截断了，要再来一轮」。
    // 只看 dates.length 无法区分「刚好写完」与「被砍到一个不剩」。
    const plan = planFor(
      rule({ frequency: 'daily', dayOfMonth: null, startsOn: '2024-01-01' }),
      today,
      100,
    )!

    expect(plan.dates.length).toBe(100)
    expect(plan.total).toBeGreaterThan(100)
    expect(plan.dates.length).toBeLessThan(plan.total)
  })

  it('额度足够时 dates.length === total（没有截断）', () => {
    const plan = planFor(rule({ dayOfMonth: 1, startsOn: '2026-08-01' }), today, 800)!
    expect(plan.dates.length).toBe(plan.total)
    expect(plan.total).toBe(3)
  })

  it('额度为 0 时不写任何东西，水位线也不动', () => {
    const plan = planFor(rule({ dayOfMonth: 1, startsOn: '2026-08-01' }), today, 0)!
    expect(plan.dates).toEqual([])
    expect(plan.total).toBe(3)
    // 水位线不能凭空前进到 ceiling
    expect(plan.watermark).toBe('2026-07-31')
  })

  it('截断之后继续补不会重复，也不会漏', () => {
    const first = planFor(
      rule({ frequency: 'daily', dayOfMonth: null, startsOn: '2024-01-01' }),
      today,
      400,
    )!
    // 下一轮：水位线 = 上一轮最后一天
    const second = planFor(
      rule({
        frequency: 'daily',
        dayOfMonth: null,
        startsOn: '2024-01-01',
        lastGeneratedOn: first.watermark,
      }),
      today,
      400,
    )!

    expect(second.dates[0]).not.toBe(first.dates.at(-1))
    // 无重复
    expect(new Set([...first.dates, ...second.dates]).size).toBe(
      first.dates.length + second.dates.length,
    )
    // 无空洞：相邻两天
    expect(second.dates[0]).toBe('2025-02-04') // 2024-01-01 + 399 天 = 2025-02-03，次日即此
  })
})

describe('nextOccurrenceAfter', () => {
  const today = '2026-10-11'

  it('本月已经过完了就指下个月', () => {
    expect(nextOccurrenceAfter(rule({ dayOfMonth: 1, startsOn: '2026-01-01' }), today)).toBe('2026-11-01')
  })

  it('本月还没到就指本月', () => {
    expect(nextOccurrenceAfter(rule({ dayOfMonth: 25, startsOn: '2026-01-01' }), today)).toBe('2026-10-25')
  })

  it('当天算「已经发生」，下一次指向未来', () => {
    expect(nextOccurrenceAfter(rule({ dayOfMonth: 11, startsOn: '2026-01-01' }), today)).toBe('2026-11-11')
  })

  it('已停用返回 null', () => {
    expect(nextOccurrenceAfter(rule({ dayOfMonth: 25, startsOn: '2026-01-01', isActive: false }), today)).toBeNull()
  })

  it('endsOn 已过返回 null', () => {
    expect(
      nextOccurrenceAfter(rule({ dayOfMonth: 25, startsOn: '2026-01-01', endsOn: '2026-10-01' }), today),
    ).toBeNull()
  })

  it('明年才生效的年度规则也能算出来', () => {
    expect(
      nextOccurrenceAfter(rule({ frequency: 'yearly', dayOfMonth: null, startsOn: '2027-03-05' }), today),
    ).toBe('2027-03-05')
  })
})
