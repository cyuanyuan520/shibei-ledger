// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { TransactionDto, TransactionListResponse, SummaryResponse } from '@shared/contracts'
import LedgerView from '@/views/LedgerView.vue'
import DisclosurePanel from '@/components/DisclosurePanel.vue'
import { queries } from '@/lib/queries'

vi.mock('@/lib/queries', () => ({ queries: { transactions: vi.fn(), summary: vi.fn() } }))
const wrappers: VueWrapper[] = []

function transaction(date: string, kind: 'expense' | 'income', amountCents: number): TransactionDto {
  return { id: date, kind, amountCents, occurredOn: date, note: '', categoryId: null,
    categoryName: null, parentCategoryId: null, parentCategoryName: null, categoryIcon: null,
    accountId: null, accountName: null, toAccountId: null, toAccountName: null,
    recurringRuleId: null, createdAt: `${date}T00:00:00Z` }
}

const items = [transaction('2026-03-01', 'expense', 1800), transaction('2026-03-04', 'income', 10000)]
const totals = { expenseCents: 1800, incomeCents: 10000, balanceCents: 8200, count: 2 }
const list: TransactionListResponse = { from: '2026-03-01', to: '2026-04-01', limit: 500,
  hasMore: false, totalCount: 2, totals,
  days: items.map((item) => ({ date: item.occurredOn, partial: false, items: [item],
    expenseCents: item.kind === 'expense' ? item.amountCents : 0,
    incomeCents: item.kind === 'income' ? item.amountCents : 0 })) }
const summary: SummaryResponse = { month: '2026-03', from: list.from, to: list.to,
  totals, averageDailyExpenseCents: 120, recent: items }

async function page() {
  const wrapper = mount(LedgerView, { global: { plugins: [createPinia()] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 15, 12))
  localStorage.clear()
  vi.mocked(queries.transactions).mockReset().mockResolvedValue(structuredClone(list))
  vi.mocked(queries.summary).mockReset().mockResolvedValue(structuredClone(summary))
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  localStorage.clear()
  vi.useRealTimers()
})

describe('流水卷头与日历', () => {
  test('横条留在台面，不放入小票；记账、空日和未来各有标记', async () => {
    const wrapper = await page()
    const strip = wrapper.find('.coverage-strip')
    expect(strip.element.closest('.receipt')).toBeNull()
    expect(strip.attributes('aria-hidden')).toBe('true')
    expect(strip.findAll('div')).toHaveLength(31)
    expect(strip.findAll('.bg-ink')).toHaveLength(2)
    expect(strip.findAll('.border-dashed')).toHaveLength(16)
    expect(strip.findAll('.border-ink\\/45')).toHaveLength(13)
    expect(wrapper.find('[aria-label="当月共 2 天有记账，展开日历"]').exists()).toBe(true)
    expect(strip.element.parentElement!.classList.contains('mb-6')).toBe(false)
    expect(wrapper.find('.space-y-6').classes()).toContain('mt-5')
    expect(wrapper.find('p.whitespace-nowrap').text()).toBe('2026 年 三月')
    expect(wrapper.find('p.ml-auto').classes()).toContain('whitespace-nowrap')
  })

  test('日历连续展开与收起，收起内容不可聚焦且保存偏好', async () => {
    const wrapper = await page()
    const panel = wrapper.findComponent(DisclosurePanel)
    expect(panel.attributes('data-open')).toBe('false')
    expect(panel.attributes('inert')).toBeDefined()
    await wrapper.find('[aria-label="当月共 2 天有记账，展开日历"]').trigger('click')
    expect(panel.attributes('data-open')).toBe('true')
    expect(panel.attributes('inert')).toBeUndefined()
    expect(panel.attributes('aria-hidden')).toBe('false')
    expect(localStorage.getItem('shibei.ledger.calendar')).toBe('1')
    await panel.find('[aria-label="收起日历"]').trigger('click')
    expect(panel.attributes('data-open')).toBe('false')
    expect(panel.attributes('inert')).toBeDefined()
    expect(localStorage.getItem('shibei.ledger.calendar')).toBe('0')
  })

  test('保留截断说明；无记录不画有记账横条', async () => {
    vi.mocked(queries.transactions).mockResolvedValueOnce({ ...list, hasMore: true })
    const partial = await page()
    expect(partial.text()).toContain('日历与天数仅统计已加载部分')
    vi.mocked(queries.transactions).mockResolvedValueOnce({ ...list, totalCount: 0, days: [] })
    const empty = await page()
    expect(empty.find('.coverage-strip').exists()).toBe(false)
    expect(empty.text()).toContain('点击「记一笔」开始记账')
  })
})
