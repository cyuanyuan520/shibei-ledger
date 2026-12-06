// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { BudgetsResponse, SummaryResponse } from '@shared/contracts'
import BudgetReceipt from '@/components/BudgetReceipt.vue'
import ConsumerIndex from '@/components/stats/ConsumerIndex.vue'
import BudgetSection from '@/components/settings/BudgetSection.vue'
import OverviewView from '@/views/OverviewView.vue'
import { queries } from '@/lib/queries'
import { readCache, writeCache } from '@/lib/resource-cache'
import type { BudgetSnapshot } from '@/composables/useBudgets'
import { useLedgerStore } from '@/stores/ledger'
import { makeBudget, makeStats } from '../fixtures/stats'

vi.mock('@/lib/queries', () => ({ queries: {
  budgets: vi.fn(), summary: vi.fn(), accounts: vi.fn(), categories: vi.fn(),
} }))
const wrappers: VueWrapper[] = []

function response(overall = true, categories = true): BudgetsResponse {
  return {
    month: '2026-03',
    overall: overall ? makeBudget({ amountCents: 4000, spentCents: 3000, remainingCents: 1000 }) : null,
    categories: categories ? [makeBudget({ id: 'food', categoryId: 'food', categoryName: '餐饮', amountCents: 2000, spentCents: 1000, remainingCents: 1000 })] : [],
  }
}

function seed(result = response()): void {
  writeCache('budgets:2026-03', { month: '2026-03', result } satisfies BudgetSnapshot)
}

function receipt() {
  const wrapper = mount(BudgetReceipt, {
    props: { month: '2026-03' }, global: { plugins: [createPinia()] },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 15, 12))
  localStorage.clear()
  vi.mocked(queries.budgets).mockReset()
  vi.mocked(queries.summary).mockReset()
  vi.mocked(queries.budgets).mockResolvedValue(response())
  vi.mocked(queries.accounts).mockResolvedValue({ accounts: [], netWorthCents: 0 })
  vi.mocked(queries.categories).mockResolvedValue({ all: [], tree: { expense: [], income: [] } })
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  localStorage.clear()
  vi.useRealTimers()
})

describe('概览预算', () => {
  test('只有分类预算时不在标题下叠加虚线和实线', async () => {
    vi.mocked(queries.budgets).mockResolvedValue(response(false, true))
    const wrapper = receipt()
    await flushPromises()
    expect(wrapper.text()).toContain('餐饮')
    expect(wrapper.findAll('.perf')).toHaveLength(2)
    expect(wrapper.findAll('.h-px')).toHaveLength(0)
  })

  test('总预算和分类预算同时存在时保留两组之间的分隔线', async () => {
    const wrapper = receipt()
    await flushPromises()
    expect(wrapper.text()).toContain('总预算')
    expect(wrapper.text()).toContain('餐饮')
    expect(wrapper.findAll('.h-px')).toHaveLength(1)
  })

  test('预算缓存首帧可见，后台请求未返回时不等待或闪出加载提示', () => {
    seed()
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const wrapper = receipt()
    expect(wrapper.text()).toContain('预算')
    expect(wrapper.text()).toContain('30.00')
    expect(wrapper.text()).toContain('40.00')
    expect(wrapper.text()).not.toContain('正在加载')
    expect(queries.budgets).toHaveBeenCalledWith('2026-03')
  })

  test('已缓存的空预算直接隐藏，不先显示再消失', () => {
    seed(response(false, false))
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const wrapper = receipt()
    expect(wrapper.find('section').exists()).toBe(false)
  })

  test('无缓存显示加载状态，错误时显示重试入口而非旧金额', async () => {
    vi.mocked(queries.budgets).mockRejectedValueOnce(new Error('offline'))
    const wrapper = receipt()
    expect(wrapper.text()).toContain('正在加载预算')
    await flushPromises()
    expect(wrapper.text()).toContain('预算加载失败')
    expect(wrapper.text()).not.toContain('30.00')
    await wrapper.find('button').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('总预算')
  })

  test('概览与预算都命中缓存时，不等两个后台请求完成就显示预算', async () => {
    seed({ month: '2026-03', overall: makeBudget({ amountCents: 4000, spentCents: 0, remainingCents: 4000, txnCount: 0 }), categories: [] })
    const summary: SummaryResponse = {
      month: '2026-03', from: '2026-03-01', to: '2026-03-31',
      totals: { expenseCents: 0, incomeCents: 0, balanceCents: 0, count: 0 },
      averageDailyExpenseCents: 0, recent: [],
    }
    writeCache('summary:2026-03:5', { month: '2026-03', summary })
    vi.mocked(queries.summary).mockReturnValue(new Promise(() => {}))
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const wrapper = mount(OverviewView, { global: { plugins: [createPinia()] } })
    wrappers.push(wrapper)
    await nextTick()
    expect(wrapper.findComponent(BudgetReceipt).text()).toContain('总预算')
    expect(wrapper.findComponent(BudgetReceipt).text()).not.toContain('正在加载预算')
    expect(queries.summary).toHaveBeenCalledTimes(1)
    expect(queries.budgets).toHaveBeenCalledTimes(1)
  })
})

describe('预算入口共用缓存', () => {
  test('统计入口读取概览/设置的缓存，生存月数直接用缓存的总预算', async () => {
    seed()
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const pinia = createPinia()
    setActivePinia(pinia)
    useLedgerStore().netWorthCents = 10000
    const wrapper = mount(ConsumerIndex, { props: { stats: makeStats() }, global: { plugins: [pinia] } })
    wrappers.push(wrapper)
    await flushPromises()
    // 缓存的总预算 ¥40.00 已可用，不必等预算请求返回。
    expect(wrapper.text().replace(/\s+/g, ' ')).toContain('生存月数2.5 个月偏紧')
    expect(wrapper.text()).not.toContain('预算未能读取')
  })

  test('设置入口读取同一缓存，保存与删除立即更新显示和缓存', async () => {
    seed()
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const wrapper = mount(BudgetSection, { global: {
      plugins: [createPinia()],
      stubs: { BudgetSheet: { name: 'BudgetSheet', props: ['open', 'month', 'budget'], emits: ['saved', 'deleted'], template: '<div />' } },
    } })
    wrappers.push(wrapper)
    expect(wrapper.text()).toContain('总预算')
    expect(wrapper.text()).not.toContain('正在加载预算')
    wrapper.findComponent({ name: 'BudgetSheet' }).vm.$emit('saved', makeBudget({ amountCents: 10000, spentCents: 3000, remainingCents: 7000 }))
    await nextTick()
    expect(wrapper.text()).toContain('100.00')
    expect(readCache<BudgetSnapshot>('budgets:2026-03')!.result.overall!.amountCents).toBe(10000)
    wrapper.findComponent({ name: 'BudgetSheet' }).vm.$emit('deleted', 'budget')
    await nextTick()
    expect(wrapper.text()).not.toContain('总预算')
    expect(readCache<BudgetSnapshot>('budgets:2026-03')!.result.overall).toBeNull()
    expect(queries.budgets).toHaveBeenCalledTimes(3)
  })
})
