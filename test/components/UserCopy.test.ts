// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { StatsResponse } from '@shared/contracts'
import StatsView from '@/views/StatsView.vue'
import ExportSection from '@/components/settings/ExportSection.vue'
import { queries } from '@/lib/queries'
import { daysInMonth, shiftMonthKey } from '@/lib/date'

vi.mock('@/lib/queries', () => ({ queries: { stats: vi.fn(), budgets: vi.fn() } }))

const wrappers: VueWrapper[] = []

function statistics(month: string): StatsResponse {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number]
  const dayCount = daysInMonth(year, monthNumber)
  return {
    month,
    from: `${month}-01`,
    to: `${month}-${dayCount}`,
    totals: { expenseCents: 3000, incomeCents: 5000, balanceCents: 2000, count: 3 },
    today: '2026-03-15',
    counts: { expense: 2, income: 1, transfer: 0 },
    largestExpenseCents: 2000,
    largestIncomeCents: 5000,
    smallExpenseCents: 3000,
    futureRecordCount: 0,
    comparison: null,
    averageDailyExpenseCents: 200,
    previous: null,
    expenseByCategory: [
      { categoryId: 'expense', name: '餐饮', icon: null, amountCents: 3000, share: 1, count: 2 },
    ],
    incomeByCategory: [
      { categoryId: 'income', name: '工资', icon: null, amountCents: 5000, share: 1, count: 1 },
    ],
    daily: Array.from({ length: dayCount }, (_, index) => ({
      date: `${month}-${String(index + 1).padStart(2, '0')}`,
      expenseCents: index === 0 ? 1000 : index === 1 ? 2000 : 0,
      incomeCents: index === 0 ? 5000 : 0,
    })),
    monthlyTrend: Array.from({ length: 4 }, (_, index) => {
      const expenseCents = index === 0 ? 1000 : index === 3 ? 3000 : 0
      const incomeCents = index === 3 ? 5000 : 0
      return {
        month: shiftMonthKey(month, index - 3),
        expenseCents,
        incomeCents,
        balanceCents: incomeCents - expenseCents,
      }
    }),
  }
}

async function showStats(): Promise<VueWrapper> {
  const wrapper = mount(StatsView, { global: { plugins: [createPinia()] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 15, 12))
  localStorage.clear()
  vi.mocked(queries.stats).mockReset()
  vi.mocked(queries.stats).mockImplementation(async (month) => statistics(month))
  vi.mocked(queries.budgets).mockReset()
  vi.mocked(queries.budgets).mockImplementation(async (month) => ({ month, overall: null, categories: [] }))
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  localStorage.clear()
  vi.useRealTimers()
})

describe('统计与导出文案', () => {
  test('图表标题与指标明确区分支出和收入', async () => {
    const wrapper = await showStats()
    expect(wrapper.text()).toContain('支出分类占比')
    expect(wrapper.text()).toContain('月度支出趋势')
    expect(wrapper.text()).toContain('每日支出')
    expect(wrapper.text()).toContain('消费指数')
    expect(wrapper.text()).toContain('恩格尔系数')
    expect(wrapper.text()).toContain('平均每笔支出')
    expect(wrapper.text()).toContain('占比')

    await wrapper.findAll('[role="tab"]')[1]!.trigger('click')
    expect(wrapper.text()).toContain('收入分类占比')
    expect(wrapper.text()).toContain('月度收入趋势')
    expect(wrapper.text()).toContain('每日收入')
    expect(wrapper.text()).not.toContain('消费指数')
    expect(wrapper.text()).toContain('平均每笔收入')
    expect(wrapper.text()).not.toContain('最低消费日')
    expect(wrapper.find('[role="group"][aria-label*="每日收入"]').attributes('aria-label')).toContain('1 天有收入')
  })

  test('月度图表显示年份、统计范围与金额尺度', async () => {
    const wrapper = await showStats()
    expect(wrapper.text()).toContain('2025 年 十二月')
    expect(wrapper.text()).toContain('截至 2026 年 三月')
    expect(wrapper.text()).toContain('最高月金额 ¥30.00')
    expect(wrapper.text()).toContain('趋势范围')
  })

  test('统计说明只解释还在展示的指标', async () => {
    const wrapper = await showStats()
    expect(wrapper.text()).toContain('月均只算有账目的已结束月份')
    expect(wrapper.text()).not.toContain('最低消费日')
    expect(wrapper.text()).not.toContain('当前月按相同天数比较')
  })

  test('无账目时最高月金额为零，不显示用于缩放的最小值', async () => {
    vi.mocked(queries.stats).mockImplementation(async (month) => {
      const result = statistics(month)
      result.totals = { expenseCents: 0, incomeCents: 0, balanceCents: 0, count: 0 }
      result.counts = { expense: 0, income: 0, transfer: 0 }
      result.largestExpenseCents = 0
      result.largestIncomeCents = 0
      result.expenseByCategory = []
      result.incomeByCategory = []
      result.daily = result.daily.map((day) => ({ ...day, expenseCents: 0, incomeCents: 0 }))
      result.monthlyTrend = result.monthlyTrend.map((point) => ({
        ...point, expenseCents: 0, incomeCents: 0, balanceCents: 0,
      }))
      return result
    })
    const wrapper = await showStats()
    expect(wrapper.text()).toContain('暂无账目')
    expect(wrapper.text()).toContain('最高月金额 ¥0.00')
    expect(wrapper.text()).not.toContain('¥0.01')
  })

  test('历史月份指标不称为本月', async () => {
    const wrapper = await showStats()
    await wrapper.find('[aria-label="上一个月"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('2026 年 二月')
    expect(wrapper.text()).not.toContain('本月支出天数')
    expect(wrapper.text()).not.toContain('本月笔数')
  })

  test('导出区只留两个下载入口，不堆说明文字', () => {
    const wrapper = mount(ExportSection)
    wrappers.push(wrapper)
    expect(wrapper.findAll('a').map((link) => link.attributes('href'))).toEqual([
      '/api/export?format=json', '/api/export?format=csv',
    ])
    expect(wrapper.text()).toContain('导出全部数据（JSON）')
    expect(wrapper.text()).toContain('导出流水表（CSV）')
    expect(wrapper.text()).not.toMatch(/金额单位|包含账户|Excel|汇总收支|完整转储|没有分类归属/)
  })
})
