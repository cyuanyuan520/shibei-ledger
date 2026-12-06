import { describe, expect, test } from 'vitest'
import type { CategoryShareDto, TrendPointDto } from '@shared/contracts'
import { consumerIndices, fallbackMonthlyExpenseCents } from '@/lib/indices'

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

describe('消费指数', () => {
  test('恩格尔系数按餐饮占比分五档', () => {
    const read = (cents: number) => consumerIndices({
      ...base, expenseCents: 10000, expenseByCategory: [share('餐饮', cents)],
    }).engel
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
    const read = (shopping: number, fun: number) => consumerIndices({
      ...base, expenseCents: 10000,
      expenseByCategory: [share('购物', shopping), share('娱乐', fun)],
    }).hedonism
    expect(read(4000, 0)).toMatchObject({ text: '40.0%', label: '及时行乐' })
    expect(read(2500, 1499).label).toBe('均衡')
    expect(read(1000, 0).label).toBe('克制')
    expect(read(999, 0).label).toBe('苦行僧')
    expect(read(0, 0)).toMatchObject({ text: '0.0%', label: '苦行僧' })
  })

  test('拿铁因子只看单笔 20 元以内的支出，并分四档', () => {
    const read = (small: number) => consumerIndices({ ...base, expenseCents: 10000, smallExpenseCents: small }).latte
    expect(read(5000).label).toBe('蚂蚁搬家')
    expect(read(3000).label).toBe('琐碎')
    expect(read(1500).label).toBe('正常')
    expect(read(1499).label).toBe('极简')
  })

  test('总支出为零时三项占比指数显示 —，不给虚构的零比例', () => {
    const result = consumerIndices({
      ...base, expenseCents: 0, expenseByCategory: [share('餐饮', 0)],
    })
    for (const reading of [result.engel, result.hedonism, result.latte]) {
      expect(reading).toEqual({ value: null, text: '—', label: null, bar: null })
    }
  })

  test('分类改名后不再计入对应指数', () => {
    const result = consumerIndices({
      ...base, expenseCents: 10000, expenseByCategory: [share('吃饭', 6000)],
    })
    expect(result.engel.text).toBe('0.0%')
  })

  test('生存月数优先用当月总预算，并按 1/3/6 个月分档', () => {
    const read = (netWorthCents: number, budgetCents: number | null) => consumerIndices({
      ...base, netWorthCents, budgetCents,
    }).survival
    expect(read(120000, 20000)).toMatchObject({ text: '6.0 个月', label: '从容', bar: 1 })
    expect(read(119999, 20000).label).toBe('安全')
    expect(read(60000, 20000).label).toBe('安全')
    expect(read(59000, 20000).label).toBe('偏紧')
    expect(read(20000, 20000).label).toBe('偏紧')
    expect(read(19999, 20000).label).toBe('告急')
    expect(read(12345, 20000).text).toBe('0.6 个月')
  })

  test('没有预算、净值为零或分母为零时生存月数不可计算', () => {
    expect(consumerIndices({ ...base, netWorthCents: 100000 }).survival.text).toBe('—')
    expect(consumerIndices({ ...base, netWorthCents: 0, budgetCents: 20000 }).survival.text).toBe('—')
    expect(consumerIndices({ ...base, netWorthCents: -100, budgetCents: 20000 }).survival.text).toBe('—')
    expect(consumerIndices({
      ...base, netWorthCents: 100000, budgetCents: 0, monthlyTrend: [trend('2026-02', 0)],
    }).survival.text).toBe('—')
  })

  test('降级分母只算有账目的已结束月份', () => {
    const points = [
      trend('2026-01', 200000),
      trend('2026-02', 0, 300000),
      trend('2026-03', 0),
      trend('2025-12', 0),
    ]
    expect(fallbackMonthlyExpenseCents(points, '2026-03-15')).toBe(100000)
    expect(consumerIndices({ ...base, netWorthCents: 300000, monthlyTrend: points }).survival).toMatchObject({
      text: '3.0 个月', label: '安全',
    })
    expect(fallbackMonthlyExpenseCents([trend('2026-03', 5000)], '2026-03-15')).toBeNull()
  })
})
