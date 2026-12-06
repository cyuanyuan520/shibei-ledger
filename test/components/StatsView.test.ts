// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { StatsResponse } from '@shared/contracts'
import StatsView from '@/views/StatsView.vue'
import CategoryStats from '@/components/stats/CategoryStats.vue'
import ConsumerIndex from '@/components/stats/ConsumerIndex.vue'
import DailyStats from '@/components/stats/DailyStats.vue'
import StatsOverview from '@/components/stats/StatsOverview.vue'
import TrendStats from '@/components/stats/TrendStats.vue'
import { queries } from '@/lib/queries'
import { writeCache } from '@/lib/resource-cache'
import { useLedgerStore } from '@/stores/ledger'
import { makeBudget, makeStats, statsGroup } from '../fixtures/stats'

vi.mock('@/lib/queries', () => ({ queries: { stats: vi.fn(), budgets: vi.fn() } }))
const wrappers: VueWrapper[] = []

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

async function page(netWorthCents = 0) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useLedgerStore().netWorthCents = netWorthCents
  const wrapper = mount(StatsView, { global: { plugins: [pinia] } })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

/** 模板换行会变成空白，断言前先压平，避免依赖缩进。 */
function flat(wrapper: { text: () => string }): string {
  return wrapper.text().replace(/\s+/g, ' ')
}

function arcs(wrapper: VueWrapper) {
  return wrapper.findAll('[data-stats-donut] circle[stroke-dasharray]')
}

function donutLabel(wrapper: VueWrapper) {
  return wrapper.find('[data-stats-donut] svg').attributes('aria-label') ?? ''
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 15, 12))
  localStorage.clear()
  vi.mocked(queries.stats).mockReset()
  vi.mocked(queries.budgets).mockReset()
  vi.mocked(queries.stats).mockImplementation(async (month, months) => makeStats(month, months))
  vi.mocked(queries.budgets).mockImplementation(async (month) => ({ month, overall: null, categories: [] }))
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  localStorage.clear()
  vi.useRealTimers()
})

describe('统计页首屏', () => {
  test('开关与月份切换控件同高，且方向键即可切换', async () => {
    const wrapper = await page()
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs).toHaveLength(2)
    for (const tab of tabs) expect(tab.classes()).toContain('h-8')
    // 与 MonthSwitcher 相同的容器处理：无内边距、溢出裁切，整体高度才一致。
    const tablist = wrapper.find('[role="tablist"]')
    expect(tablist.classes()).toEqual(expect.arrayContaining(['overflow-hidden', 'rounded-md']))
    expect(tablist.classes()).not.toContain('p-0.5')
    expect(wrapper.find('[aria-label="上一个月"]').element.parentElement!.className).toContain('overflow-hidden')

    await tabs[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(tabs[1]!.attributes('aria-selected')).toBe('true')
    await tabs[1]!.trigger('keydown', { key: 'Home' })
    expect(tabs[0]!.attributes('aria-selected')).toBe('true')
  })

  test('首屏两张小票都跟着开关变化', async () => {
    const wrapper = await page()
    const overview = wrapper.findComponent(StatsOverview)
    const category = wrapper.findComponent(CategoryStats)

    expect(flat(overview)).toContain('支出日均 2.00')
    expect(flat(overview)).not.toContain('收入日均')
    expect(flat(category)).toContain('支出分类占比')
    expect(donutLabel(wrapper)).toContain('餐饮 100.0%')

    await wrapper.find('#stats-income-tab').trigger('click')

    expect(flat(overview)).toContain('收入日均 3.33')
    expect(flat(overview)).not.toContain('支出日均')
    expect(flat(category)).toContain('收入分类占比')
    expect(flat(category)).toContain('工资')
    expect(donutLabel(wrapper)).toContain('工资 100.0%')
    expect(donutLabel(wrapper)).not.toContain('餐饮')
    expect(wrapper.find('#stats-income-tab').classes()).toContain('text-paper')
    expect(wrapper.find('[data-segment-indicator]').exists()).toBe(true)
  })

  test('小票顺序为总额、分类、每日、趋势、消费指数、说明', async () => {
    const wrapper = await page()
    const html = wrapper.html()
    const overviewIndex = html.indexOf('转账')
    const donutIndex = html.indexOf('data-stats-donut')
    const dailyIndex = html.indexOf('aria-label="查看日期"')
    const trendIndex = html.indexOf('aria-label="趋势范围"')
    const indexIndex = html.indexOf('data-stats-indices')
    const notesIndex = html.indexOf('统计说明')

    expect(overviewIndex).toBeGreaterThan(-1)
    expect(overviewIndex).toBeLessThan(donutIndex)
    expect(donutIndex).toBeLessThan(dailyIndex)
    expect(dailyIndex).toBeLessThan(trendIndex)
    expect(trendIndex).toBeLessThan(indexIndex)
    expect(indexIndex).toBeLessThan(notesIndex)
    expect(flat(wrapper)).toContain('2026 年 三月')
  })

  test('卡片不再印编号', async () => {
    const wrapper = await page()
    expect(wrapper.text()).not.toMatch(/202603-[SDT]/)
  })
})

describe('分类占比', () => {
  test('图例与圆环一一对应，展开可看到并入其他的分类', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6,
      Array.from({ length: 7 }, (_, index) => statsGroup('2026-03-01', 'expense', (index + 1) * 100, {
        categoryId: `category-${index}`,
        categoryName: `分类${index + 1}`,
        count: index === 0 ? 10 : 1,
        maximumCents: (index + 1) * 100,
      })),
    ))
    const wrapper = await page()
    const category = wrapper.findComponent(CategoryStats)

    expect(arcs(wrapper)).toHaveLength(5)
    expect(donutLabel(wrapper)).toContain('分类7 25.0%')
    expect(donutLabel(wrapper)).toContain('其他 3 项 21.4%')
    expect(flat(category)).toContain('7 个分类 · 16 笔')
    // 圆环画 5 段（前 4 项 + 其他），图例就列 5 行，顺序一致。
    expect(category.findAll('li')).toHaveLength(5)
    const labels = category.findAll('li button').map((row) => row.text())
    expect(labels[0]).toContain('分类7')
    expect(labels[0]).toContain('25.0%')
    expect(labels.filter((row) => row.includes('其他 3 项'))).toHaveLength(1)
    expect(labels.find((row) => row.includes('其他'))).toContain('21.4%')
    // 墨色依次变浅，与圆弧从 12 点起的顺序一致。
    const opacity = wrapper.findAll('[data-stats-donut] circle[stroke-dasharray]')
      .map((el) => Number(/stroke-opacity:\s*([\d.]+)/.exec(el.attributes('style') ?? '')?.[1]))
    expect(opacity).toHaveLength(5)
    expect([...opacity].sort((a, b) => b - a)).toEqual(opacity)

    const expand = category.findAll('button').find((button) => button.text().includes('查看其余'))!
    expect(expand.text()).toContain('查看其余 3 个分类')
    await expand.trigger('click')
    expect(category.findAll('li')).toHaveLength(8)
    expect(expand.attributes('aria-expanded')).toBe('true')
  })

  test('直接点圆环上的扇区也能切换高亮，再点一次还原', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6,
      Array.from({ length: 6 }, (_, index) => statsGroup('2026-03-01', 'expense', (index + 1) * 1000, {
        categoryId: `category-${index}`,
        categoryName: `分类${index + 1}`,
        maximumCents: (index + 1) * 1000,
      })),
    ))
    const wrapper = await page()
    const category = wrapper.findComponent(CategoryStats)
    const donut = wrapper.find('[data-stats-donut]')
    const rows = category.findAll('li button')
    // 圆环段与图例同序：第二段就是图例第二行。
    const arc = wrapper.findAll('[data-stats-donut] circle[stroke-dasharray]')[1]!

    await arc.trigger('click')
    expect(rows[1]!.attributes('aria-pressed')).toBe('true')
    expect(rows[0]!.attributes('aria-pressed')).toBe('false')
    expect(donut.text()).toContain('分类5')
    expect(donut.text()).toContain('23.8%')

    await arc.trigger('click')
    expect(rows[1]!.attributes('aria-pressed')).toBe('false')
    expect(donut.text()).toContain('分类6')
  })

  test('点选分类时圆心与高亮跟着走，再点一次还原', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6,
      Array.from({ length: 6 }, (_, index) => statsGroup('2026-03-01', 'expense', (index + 1) * 1000, {
        categoryId: `category-${index}`,
        categoryName: `分类${index + 1}`,
        maximumCents: (index + 1) * 1000,
      })),
    ))
    const wrapper = await page()
    const category = wrapper.findComponent(CategoryStats)
    const donut = wrapper.find('[data-stats-donut]')
    const rows = category.findAll('li button')
    // 圆心默认显示占比最大的一项，墨色最深的一段与它对应。
    expect(donut.text()).toContain('分类6')
    expect(donut.text()).toContain('28.6%')
    expect(rows[0]!.attributes('aria-pressed')).toBe('false')

    const arcOpacity = () => wrapper.findAll('[data-stats-donut] circle[stroke-dasharray]')
      .map((el) => Number(/stroke-opacity:\s*([\d.]+)/.exec(el.attributes('style') ?? '')?.[1]))
    expect(arcOpacity()).toEqual([1, 0.68, 0.45, 0.28, 0.15])

    await rows[1]!.trigger('click')
    expect(rows[1]!.attributes('aria-pressed')).toBe('true')
    expect(donut.text()).toContain('分类5')
    expect(donut.text()).toContain('23.8%')
    // 选中段高亮成满墨色，其余段变淡，色块与圆弧一致。
    expect(arcOpacity()).toEqual([0.3, 1, 0.135, 0.084, 0.045])
    // 浅色分类的色块选中后也变成满墨色，与圆弧一致。
    const swatchOpacity = (index: number) => Number(
      /fill-opacity:\s*([\d.]+)/.exec(category.findAll('li button svg')[index]!.find('rect').attributes('style') ?? '')?.[1])
    expect(swatchOpacity(1)).toBe(1)
    expect(swatchOpacity(2)).toBeCloseTo(0.45)

    await rows[1]!.trigger('click')
    expect(rows[1]!.attributes('aria-pressed')).toBe('false')
    expect(swatchOpacity(1)).toBeCloseTo(0.68)
    expect(donut.text()).toContain('分类6')
  })

  test('合计只保留平均每笔与最大单笔，不重复印支出合计', async () => {
    const wrapper = await page()
    const category = wrapper.findComponent(CategoryStats)
    expect(category.findAll('button').some((button) => button.text().includes('查看其余'))).toBe(false)
    expect(flat(category)).not.toContain('支出合计')
    expect(flat(category)).toContain('平均每笔支出15.00')
    expect(flat(category)).toContain('最大单笔支出20.00')
    expect(arcs(wrapper)).toHaveLength(1)
  })

  test('没有该类型账目时圆环不渲染，并给出空态', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, [
      statsGroup('2026-03-01', 'income', 5000),
    ]))
    const wrapper = await page()
    const category = wrapper.findComponent(CategoryStats)
    expect(flat(category)).toContain('这个月没有支出')
    expect(arcs(wrapper)).toHaveLength(0)
    await wrapper.find('#stats-income-tab').trigger('click')
    expect(arcs(wrapper)).toHaveLength(1)
  })
})

describe('消费指数', () => {
  async function indexPage(netWorthCents = 0) {
    vi.mocked(queries.stats).mockResolvedValue({
      ...makeStats('2026-03', 6, [
        statsGroup('2026-03-01', 'expense', 6000, { categoryId: 'food', categoryName: '餐饮' }),
        statsGroup('2026-03-02', 'expense', 3000, { categoryId: 'shop', categoryName: '购物' }),
        statsGroup('2026-03-03', 'expense', 1000, { categoryId: 'fun', categoryName: '娱乐' }),
      ]),
      smallExpenseCents: 4000,
    })
    vi.mocked(queries.budgets).mockResolvedValue({
      month: '2026-03', overall: makeBudget({ amountCents: 20000 }), categories: [],
    })
    return page(netWorthCents)
  }

  test('四项指数各给数值与分档标签', async () => {
    const wrapper = await indexPage(60000)
    const card = wrapper.findComponent(ConsumerIndex)
    const rows = flat(card)
    expect(rows).toContain('01恩格尔系数60.0%贫困')
    expect(rows).toContain('02享乐指数40.0%放纵')
    expect(rows).toContain('03拿铁因子40.0%细碎')
    expect(rows).toContain('04生存月数3.0 个月稳妥')
    expect(card.findAll('[data-stats-indices] li')).toHaveLength(4)
    // 刻度条每项 20 格。
    expect(card.findAll('[data-stats-indices] li')[0]!.findAll('[role="img"] span')).toHaveLength(20)
  })

  test('盖消费人格印章，并给一句按月笔数轮换的点评', async () => {
    const wrapper = await indexPage(60000)
    const card = wrapper.findComponent(ConsumerIndex)
    expect(card.find('[data-stats-persona]').text()).toBe('温饱边缘')
    const comment = card.find('[data-stats-comment]').text()
    // 当月 3 笔：前半句取饮食特征，后半句取稳健存款。
    expect(comment).toContain('吃饭')
    expect(comment).toContain('按目前节奏走问题不大')
  })

  test('收入页不显示消费指数', async () => {
    const wrapper = await indexPage(60000)
    expect(wrapper.findComponent(ConsumerIndex).exists()).toBe(true)
    await wrapper.find('#stats-income-tab').trigger('click')
    expect(wrapper.findComponent(ConsumerIndex).exists()).toBe(false)
    expect(wrapper.text()).not.toContain('消费指数')
  })

  test('没有支出时三项占比显示 —，不虚构零比例', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, []))
    const wrapper = await page(60000)
    const card = flat(wrapper.findComponent(ConsumerIndex))
    expect(card).toContain('恩格尔系数—')
    expect(card).toContain('享乐指数—')
    expect(card).toContain('拿铁因子—')
    expect(wrapper.find('[data-stats-persona]').exists()).toBe(false)
    expect(wrapper.find('[data-stats-comment]').exists()).toBe(false)
  })

  test('预算读取失败时生存月数按有账目月份的支出估算，并可重试', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, [
      statsGroup('2026-02-10', 'expense', 5000),
      statsGroup('2026-03-01', 'expense', 1000),
    ]))
    vi.mocked(queries.budgets).mockRejectedValue(new Error('offline'))
    const wrapper = await page(10000)
    const card = wrapper.findComponent(ConsumerIndex)
    expect(flat(card)).toContain('生存月数2.0 个月偏紧')
    expect(flat(card)).toContain('预算未能读取')
    const budgetCalls = vi.mocked(queries.budgets).mock.calls.length
    await card.find('button').trigger('click')
    await flushPromises()
    expect(vi.mocked(queries.budgets).mock.calls.length).toBe(budgetCalls + 1)
  })
})

describe('总额、对比与预算', () => {
  test('亏损结余保留负号，转账只算笔数', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, [
      statsGroup('2026-03-01', 'expense', 3000),
      statsGroup('2026-03-01', 'income', 1000),
      statsGroup('2026-03-02', 'transfer', 99999),
    ]))
    const wrapper = await page()
    const overview = flat(wrapper.findComponent(StatsOverview))
    expect(overview).toContain('−20.00')
    expect(overview).toContain('结余率 −200.0%')
    expect(overview).toContain('转账 1 笔')
    expect(overview).not.toContain('999.99')
  })

  test('只有转账时不出现 NaN，也没有虚构的均值', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, [statsGroup('2026-03-01', 'transfer', 99999)]))
    const wrapper = await page()
    expect(flat(wrapper)).not.toMatch(/NaN|Infinity/)
    expect(flat(wrapper.findComponent(StatsOverview))).toContain('结余率 —')
    expect(flat(wrapper.findComponent(StatsOverview))).toContain('支出日均 0.00')
    expect(flat(wrapper)).toContain('这个月没有支出')
    expect(flat(wrapper)).not.toContain('暂无账目')
  })
})

describe('每日与趋势', () => {
  test('点击、方向键与日期选择框更新当天收支，指标只留日均与最高日', async () => {
    const wrapper = mount(DailyStats, { props: { stats: makeStats(), side: 'expense' }, attachTo: document.body })
    wrappers.push(wrapper)
    expect(flat(wrapper)).toContain('日均支出2.00')
    expect(flat(wrapper)).toContain('最高日支出2 日 · 20.00')
    for (const removed of ['支出天数', '有支出时的日均', '最低消费日', '无支出天数', '最长连续无支出', '天数统计截至']) {
      expect(flat(wrapper)).not.toContain(removed)
    }
    const columns = wrapper.findAll('[aria-controls="stats-day-detail"]')
    // 已过 15 天可点，剩下的未来空白日只是占位的柱子。
    expect(columns).toHaveLength(15)
    expect(wrapper.findAll('[aria-label="查看日期"] option')).toHaveLength(15)
    expect(wrapper.find('button[aria-label^="2026-03-16"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label^="2026-03-31"]').exists()).toBe(false)
    await columns[0]!.trigger('click')
    expect(wrapper.find('#stats-day-detail').text()).toContain('结余+40.00')
    await columns[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.find('#stats-day-detail').text()).toContain('结余−20.00')
    expect(document.activeElement).toBe(columns[1]!.element)
    expect(wrapper.findAll('[aria-controls="stats-day-detail"][tabindex="0"]')).toHaveLength(1)
    await wrapper.find('[aria-label="查看日期"]').setValue('2026-03-03')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('支出0.00')
    // 方向键不会越过最后一个可选日期，落到未来的空白日上。
    await wrapper.find('[aria-label="查看日期"]').setValue('2026-03-15')
    const lastButton = wrapper.findAll('[aria-controls="stats-day-detail"]').at(-1)!
    await lastButton.trigger('keydown', { key: 'ArrowRight' })
    expect(await wrapper.find('[aria-label="查看日期"]').element).toHaveProperty('value', '2026-03-15')
    await lastButton.trigger('keydown', { key: 'End' })
    expect(await wrapper.find('[aria-label="查看日期"]').element).toHaveProperty('value', '2026-03-15')
    await wrapper.setProps({ side: 'income' })
    expect(flat(wrapper)).toContain('每日收入')
    expect(flat(wrapper)).toContain('日均收入3.33')
  })

  test('未来月份没有虚假的日均，已记录金额仍可查看', async () => {
    const wrapper = mount(DailyStats, { props: { stats: makeStats('2026-04'), side: 'expense' } })
    wrappers.push(wrapper)
    expect(flat(wrapper)).toContain('月份未开始，暂无天数统计')
    expect(flat(wrapper)).not.toContain('日均支出')
    // 只有记过账的未来日期才可点，空白未来日不可点。
    expect(wrapper.findAll('[aria-controls="stats-day-detail"]')).toHaveLength(2)
    expect(wrapper.findAll('[aria-label="查看日期"] option')).toHaveLength(2)
    expect(wrapper.find('button[aria-label^="2026-04-03"]').exists()).toBe(false)
    await wrapper.find('[aria-label="查看日期"]').setValue('2026-04-02')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('支出20.00')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('未来日期')
  })

  test('当月未来日期里只有记过账的那些可以选', async () => {
    const stats = makeStats('2026-03', 6, [statsGroup('2026-03-20', 'expense', 3000)])
    const wrapper = mount(DailyStats, { props: { stats, side: 'expense' } })
    wrappers.push(wrapper)
    // 3 月 1–15 日 + 唯一记了账的 20 日。
    expect(wrapper.findAll('[aria-controls="stats-day-detail"]')).toHaveLength(16)
    expect(wrapper.findAll('[aria-label="查看日期"] option')).toHaveLength(16)
    expect(wrapper.find('button[aria-label^="2026-03-21"]').exists()).toBe(false)
    await wrapper.find('[aria-label="查看日期"]').setValue('2026-03-20')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('支出30.00')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('未来日期')
    expect(wrapper.find('[aria-label="查看日期"]').element).toHaveProperty('value', '2026-03-20')
  })

  test('趋势跳过开头的空月份，月均只算有账目的已结束月份', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, [
      statsGroup('2026-02-10', 'expense', 5000),
      statsGroup('2026-03-01', 'expense', 1000),
    ]))
    const wrapper = await page()
    const trend = wrapper.findComponent(TrendStats)
    const months = trend.findAll('li').map((row) => flat(row).slice(0, 8))
    expect(months).toHaveLength(2)
    expect(flat(trend)).not.toContain('2025 年 十月')
    expect(flat(trend)).toContain('2026 年 二月')
    expect(flat(trend)).toContain('最高月金额 ¥50.00')
    expect(flat(trend)).toContain('月均支出50.00')
    await trend.find('summary').trigger('click')
    expect(trend.findAll('tbody tr')).toHaveLength(2)
    expect(flat(trend)).toContain('月均只算有账目的已结束月份')
  })
})

describe('加载与刷新', () => {
  test('趋势范围切换请求 12 个月，保留其余小票与所选日期', async () => {
    const wrapper = await page()
    const daily = wrapper.findComponent(DailyStats)
    const donutBefore = donutLabel(wrapper)
    await daily.find('[aria-label="查看日期"]').setValue('2026-03-01')
    const select = daily.find('[aria-label="查看日期"]').element

    const pending = deferred<StatsResponse>()
    vi.mocked(queries.stats).mockReturnValueOnce(pending.promise)
    await wrapper.find('[aria-label="趋势范围"]').setValue('12')

    expect(flat(wrapper)).toContain('正在加载趋势')
    expect(wrapper.findComponent(StatsOverview).exists()).toBe(true)
    expect(donutLabel(wrapper)).toBe(donutBefore)
    expect(wrapper.find('[aria-label="查看日期"]').element).toBe(select)
    expect(queries.budgets).toHaveBeenCalledTimes(1)

    pending.resolve(makeStats('2026-03', 12))
    await flushPromises()
    expect(wrapper.find('[aria-label="查看日期"]').element).toBe(select)
    expect(wrapper.find('[aria-label="查看日期"]').element).toHaveProperty('value', '2026-03-01')
    expect(flat(wrapper)).toContain('近 12 个月')
    expect(wrapper.findComponent(TrendStats).findAll('tbody tr')).toHaveLength(2)
  })

  test('月份快速切换时，较晚返回的旧月份不覆盖新月份', async () => {
    const wrapper = await page()
    const february = deferred<StatsResponse>()
    const january = deferred<StatsResponse>()
    vi.mocked(queries.stats).mockImplementation((month) => month === '2026-02' ? february.promise : january.promise)
    await wrapper.find('[aria-label="上一个月"]').trigger('click')
    await wrapper.find('[aria-label="上一个月"]').trigger('click')
    january.resolve(makeStats('2026-01'))
    await flushPromises()
    expect(flat(wrapper.findComponent(StatsOverview))).toContain('2026 年 一月')
    february.resolve(makeStats('2026-02'))
    await flushPromises()
    expect(flat(wrapper.findComponent(StatsOverview))).toContain('2026 年 一月')
    expect(flat(wrapper.findComponent(StatsOverview))).not.toContain('二月')
  })

  test('记账修订后刷新统计与预算', async () => {
    await page()
    const previousStats = vi.mocked(queries.stats).mock.calls.length
    const previousBudgets = vi.mocked(queries.budgets).mock.calls.length
    useLedgerStore().touch()
    await flushPromises()
    expect(queries.stats).toHaveBeenCalledTimes(previousStats + 1)
    expect(queries.budgets).toHaveBeenCalledTimes(previousBudgets + 1)
  })

  test('历史月份不把指标写成本月', async () => {
    const wrapper = await page()
    await wrapper.find('[aria-label="上一个月"]').trigger('click')
    await flushPromises()
    expect(flat(wrapper.findComponent(StatsOverview))).toContain('2026 年 二月')
    expect(flat(wrapper)).toContain('日均支出')
    expect(flat(wrapper)).not.toContain('本月支出天数')
    expect(flat(wrapper)).not.toContain('本月笔数')
  })

  test('空账簿不出现 NaN 或虚构的金额', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, []))
    const wrapper = await page()
    expect(flat(wrapper)).toContain('暂无账目')
    expect(flat(wrapper)).toContain('最高月金额 ¥0.00')
    expect(flat(wrapper)).toContain('所选范围内没有账目')
    expect(flat(wrapper)).toContain('这个月没有支出')
    expect(flat(wrapper)).not.toMatch(/NaN|Infinity/)
  })

  test('统计请求失败时优先展示错误，重试恢复数据', async () => {
    vi.mocked(queries.stats).mockRejectedValueOnce(new Error('offline'))
    const wrapper = await page()
    expect(flat(wrapper)).toContain('统计加载失败')
    expect(flat(wrapper)).not.toContain('暂无账目')
    await wrapper.findAll('button').find((button) => button.text() === '重试')!.trigger('click')
    await flushPromises()
    expect(flat(wrapper)).toContain('分类占比')
  })

  test('旧结构缓存不用于新统计页', async () => {
    writeCache('stats:v2:2026-03:6', { month: '2026-03', stats: { totals: { count: 999 } } })
    const pending = deferred<StatsResponse>()
    vi.mocked(queries.stats).mockReturnValue(pending.promise)
    const wrapper = await page()
    expect(flat(wrapper)).toContain('正在加载')
    expect(flat(wrapper)).not.toContain('999')
    pending.resolve(makeStats())
    await flushPromises()
    expect(arcs(wrapper)).toHaveLength(1)
    expect(donutLabel(wrapper)).toContain('餐饮')
  })
})
