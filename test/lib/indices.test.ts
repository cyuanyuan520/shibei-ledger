import { describe, expect, test } from 'vitest'
import type { CategoryShareDto, TrendPointDto } from '@shared/contracts'
import { consumerComment, consumerIndices, consumerPersona, fallbackMonthlyExpenseCents } from '@/lib/indices'

function share(name: string, amountCents: number): CategoryShareDto {
  return { categoryId: name, name, icon: null, amountCents, share: 0, count: 1 }
}

function trend(month: string, expenseCents: number, incomeCents = 0): TrendPointDto {
  return { month, expenseCents, incomeCents, balanceCents: incomeCents - expenseCents }
}

const base = {
  expenseCents: 10000,
  smallExpenseCents: 0,
  expenseByCategory: [] as CategoryShareDto[],
  netWorthCents: 0,
  budgetCents: null as number | null,
  monthlyTrend: [] as TrendPointDto[],
  today: '2026-03-15',
}

interface Craft {
  expenseCents?: number
  /** 餐饮 */
  engelCents?: number
  /** 购物 + 娱乐 */
  funCents?: number
  smallCents?: number
  netWorthCents?: number
  budgetCents?: number | null
  monthlyTrend?: TrendPointDto[]
}

function craft(options: Craft = {}) {
  const expenseCents = options.expenseCents ?? 10000
  return consumerIndices({
    ...base,
    expenseCents,
    smallExpenseCents: options.smallCents ?? 0,
    expenseByCategory: [
      share('餐饮', options.engelCents ?? 0),
      share('购物', options.funCents ?? 0),
    ],
    netWorthCents: options.netWorthCents ?? 0,
    budgetCents: options.budgetCents ?? null,
    monthlyTrend: options.monthlyTrend ?? [],
  })
}

describe('消费指数', () => {
  test('恩格尔系数按餐饮占比分五档', () => {
    const read = (cents: number) => craft({ engelCents: cents }).engel
    expect(read(9000)).toMatchObject({ text: '90.0%', label: '贫困' })
    expect(read(6000).label).toBe('贫困')
    expect(read(5999).label).toBe('温饱')
    expect(read(5000).label).toBe('温饱')
    expect(read(4000).label).toBe('小康')
    expect(read(3000).label).toBe('富裕')
    expect(read(2999).label).toBe('富足')
    expect(read(0)).toMatchObject({ text: '0.0%', label: '富足', bar: 0 })
  })

  test('享乐指数把购物与娱乐合起来算，并分四档', () => {
    const read = (cents: number) => craft({ funCents: cents }).hedonism
    expect(read(4000)).toMatchObject({ text: '40.0%', label: '放纵' })
    expect(read(3999).label).toBe('适中')
    expect(read(2500).label).toBe('适中')
    expect(read(1000).label).toBe('克制')
    expect(read(999).label).toBe('极简')
    expect(read(0)).toMatchObject({ text: '0.0%', label: '极简' })
  })

  test('拿铁因子只看单笔 20 元以内的支出，并分四档', () => {
    const read = (cents: number) => craft({ smallCents: cents }).latte
    expect(read(5000).label).toBe('琐碎')
    expect(read(3000).label).toBe('细碎')
    expect(read(1500).label).toBe('正常')
    expect(read(1499).label).toBe('整洁')
  })

  test('生存月数优先用当月总预算，且 12 个月封顶刻度', () => {
    const read = (netWorthCents: number, budgetCents: number | null) =>
      craft({ netWorthCents, budgetCents }).survival
    expect(read(240000, 20000)).toMatchObject({ text: '12.0 个月', label: '从容', bar: 1 })
    expect(read(239999, 20000).label).toBe('充裕')
    expect(read(120000, 20000).label).toBe('充裕')
    expect(read(119999, 20000).label).toBe('稳妥')
    expect(read(60000, 20000).label).toBe('稳妥')
    expect(read(59999, 20000).label).toBe('偏紧')
    expect(read(20000, 20000).label).toBe('偏紧')
    expect(read(19999, 20000).label).toBe('告急')
    expect(read(12345, 20000).text).toBe('0.6 个月')
  })

  test('总支出为零时三项占比显示 —，不给虚构的零比例', () => {
    const result = craft({ expenseCents: 0, engelCents: 0 })
    for (const reading of [result.engel, result.hedonism, result.latte]) {
      expect(reading).toEqual({ value: null, text: '—', label: null, bar: null })
    }
  })

  test('分类改名后不再计入对应指数', () => {
    const result = consumerIndices({
      ...base,
      expenseCents: 10000,
      expenseByCategory: [share('吃饭', 6000)],
    })
    expect(result.engel.text).toBe('0.0%')
  })

  test('没有预算、净值为零或分母为零时生存月数不可计算', () => {
    expect(craft({ netWorthCents: 100000 }).survival.text).toBe('—')
    expect(craft({ netWorthCents: 0, budgetCents: 20000 }).survival.text).toBe('—')
    expect(craft({ netWorthCents: -100, budgetCents: 20000 }).survival.text).toBe('—')
    expect(craft({ netWorthCents: 100000, budgetCents: 0, monthlyTrend: [trend('2026-02', 0)] }).survival.text).toBe('—')
  })

  test('降级分母只算有账目的已结束月份', () => {
    const points = [
      trend('2026-01', 200000),
      trend('2026-02', 0, 300000),
      trend('2026-03', 0),
      trend('2025-12', 0),
    ]
    expect(fallbackMonthlyExpenseCents(points, '2026-03-15')).toBe(100000)
    expect(craft({ netWorthCents: 300000, monthlyTrend: points }).survival).toMatchObject({
      text: '3.0 个月', label: '稳妥',
    })
    expect(fallbackMonthlyExpenseCents([trend('2026-03', 5000)], '2026-03-15')).toBeNull()
  })
})

describe('消费人格印章', () => {
  test('没有支出数据时不盖章', () => {
    expect(consumerPersona(craft({ expenseCents: 0 }))).toBeNull()
  })

  test('按固定优先级取第一个命中的标签', () => {
    // 生存 <1 压过「精致穷」。
    expect(consumerPersona(craft({ funCents: 5000, netWorthCents: 10000, budgetCents: 20000 }))).toBe('家徒四壁')
    expect(consumerPersona(craft({ funCents: 5000, netWorthCents: 40000, budgetCents: 20000 }))).toBe('精致穷')
    expect(consumerPersona(craft({ engelCents: 5500, funCents: 500, smallCents: 1000 }))).toBe('挂壁仔')
    expect(consumerPersona(craft({ funCents: 5000, smallCents: 1000 }))).toBe('该省省该花花')
    expect(consumerPersona(craft({ funCents: 2000, smallCents: 6000 }))).toBe('人间碎钞机')
    expect(consumerPersona(craft({ engelCents: 6500, funCents: 2000, smallCents: 1000 }))).toBe('温饱边缘')
    expect(consumerPersona(craft({ funCents: 4500, smallCents: 2500 }))).toBe('享乐偏高')
    expect(consumerPersona(craft({ engelCents: 3000, funCents: 500, smallCents: 1000 }))).toBe('极简消费')
    expect(consumerPersona(craft({
      engelCents: 3000, funCents: 2000, smallCents: 2500, netWorthCents: 80000, budgetCents: 10000,
    }))).toBe('赛博仓鼠')
    expect(consumerPersona(craft({
      engelCents: 3000, funCents: 3000, smallCents: 2500, netWorthCents: 150000, budgetCents: 10000,
    }))).toBe('储备充裕')
    expect(consumerPersona(craft({
      engelCents: 3000, funCents: 3000, smallCents: 2500, netWorthCents: 40000, budgetCents: 10000,
    }))).toBe('消费均衡')
  })
})

describe('小票点评', () => {
  test('没有支出数据时不点评', () => {
    expect(consumerComment(craft({ expenseCents: 0 }), 3)).toBeNull()
  })

  test('命中专属情境，并按当月笔数稳定轮换文案', () => {
    const indices = craft({ funCents: 5000, netWorthCents: 10000, budgetCents: 20000 })
    expect(consumerComment(indices, 0)).toBe(
      '账面存款已不足一个月开销，喜提家徒四壁认证，当下最紧要的不是研究怎么省，而是尽快回血。')
    expect(consumerComment(indices, 1)).toBe('余粮见底，距离吃土只有一步之遥，本月建议开启省钱模式，非必要不掏钱。')
    // 笔数取模：3 % 3 回到第一句。
    expect(consumerComment(indices, 3)).toBe(consumerComment(indices, 0))
    // 同一份账单重复渲染得到同一句。
    expect(consumerComment(indices, 7)).toBe(consumerComment(indices, 7))
  })

  test('专属情境优先于拼接点评', () => {
    const indices = craft({ funCents: 5000, smallCents: 1000 })
    expect(consumerComment(indices, 0)).toBe(
      '平时连 20 块以内的小零碎都舍不得买，转头在购物娱乐上出手毫不眨眼，主打一个该省省该花花。')
  })

  test('常规月份拼「消费特征 + 存款评价」，两句各按笔数轮换', () => {
    const indices = craft({ engelCents: 3500, funCents: 3000, smallCents: 2500, netWorthCents: 40000, budgetCents: 10000 })
    expect(consumerComment(indices, 0)).toBe(
      '本月各项支出分布相对均衡，没有明显的偏科；当前存款尚可，消费节奏仍在可控范围内。')
    expect(consumerComment(indices, 1)).toBe(
      '整体消费结构平稳，各项开支比例都在常规区间；兜里还有几个月的底气，按目前节奏走问题不大。')
  })

  test('缺少预算或资产数据时后半句换成提示', () => {
    const indices = craft({ engelCents: 6500, funCents: 2000, smallCents: 2500 })
    expect(consumerComment(indices, 0)).toBe(
      '本月开销高度集中在饮食上；设置月度预算后，就能顺便算出存款够花几个月。')
    expect(consumerComment(indices, 1)).toBe(
      '账单里绝大部分都是吃饭钱；暂未检测到预算或资产数据，补充后可解锁存款评估。')
  })
})
