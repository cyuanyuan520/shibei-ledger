// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { StatsResponse } from '@shared/contracts'
import StatsView from '@/views/StatsView.vue'
import BudgetStats from '@/components/stats/BudgetStats.vue'
import CategoryStats from '@/components/stats/CategoryStats.vue'
import ComparisonStats from '@/components/stats/ComparisonStats.vue'
import DailyStats from '@/components/stats/DailyStats.vue'
import StatsOverview from '@/components/stats/StatsOverview.vue'
import WeekdayStats from '@/components/stats/WeekdayStats.vue'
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

async function page() {
  const wrapper = mount(StatsView, { global: { plugins: [createPinia()] } })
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

  test('小票顺序为总额、分类、每日', async () => {
    const wrapper = await page()
    const html = wrapper.html()
    const overviewIndex = html.indexOf('转账')
    const donutIndex = html.indexOf('data-stats-donut')
    const dailyIndex = html.indexOf('aria-label="查看日期"')

    expect(overviewIndex).toBeGreaterThan(-1)
    expect(overviewIndex).toBeLessThan(donutIndex)
    expect(donutIndex).toBeLessThan(dailyIndex)
    expect(flat(wrapper)).toContain('2026 年 三月')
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

  test('分类只有一项时不显示排序与展开，合计与平均值仍完整', async () => {
    const wrapper = await page()
    const category = wrapper.findComponent(CategoryStats)
    expect(category.findAll('button').some((button) => button.text().includes('查看其余'))).toBe(false)
    expect(flat(category)).toContain('支出合计30.00')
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

  test('对比只展示所选类型，并给出区间和比例', async () => {
    const wrapper = await page()
    const comparison = flat(wrapper.findComponent(ComparisonStats))
    expect(comparison).toContain('上月同期对比')
    expect(comparison).toContain('本期 3月1–15日')
    expect(comparison).toContain('上期 2月1–15日')
    expect(comparison).toContain('支出增减+10.00')
    expect(comparison).toContain('+50.0%')
    expect(comparison).toContain('同期结余+20.00')
    expect(comparison).toContain('支出变化排行')

    await wrapper.find('#stats-income-tab').trigger('click')
    const income = flat(wrapper.findComponent(ComparisonStats))
    expect(income).toContain('收入增减+50.00')
    expect(income).toContain('上月同期为零')
    expect(income).toContain('收入变化排行')
    expect(income).not.toContain('支出增减')
  })

  test('预算只列出超支分类，并与其余统计使用同一快照', async () => {
    vi.mocked(queries.budgets).mockResolvedValue({
      month: '2026-03',
      overall: makeBudget(),
      categories: [
        makeBudget({ id: 'food-budget', categoryId: 'food', categoryName: '餐饮', amountCents: 1000 }),
        makeBudget({ id: 'rent-budget', categoryId: 'rent', categoryName: '住房', amountCents: 100000 }),
      ],
    })
    const wrapper = await page()
    const budget = flat(wrapper.findComponent(BudgetStats))
    expect(budget).toContain('30.00 / 40.00')
    expect(budget).toContain('75.0%')
    expect(budget).toContain('剩余额度¥10.00')
    expect(budget).toContain('剩余日均额度¥0.62')
    expect(budget).toContain('预计月底支出¥62.00')
    expect(budget).toContain('超支分类 1 项')
    expect(budget).toContain('超出 ¥20.00')
    expect(budget).not.toContain('住房')
  })

  test('分类预算未超支时不列明细，未设总预算时说明分类独立统计', async () => {
    vi.mocked(queries.budgets).mockResolvedValue({
      month: '2026-03',
      overall: null,
      categories: [makeBudget({ id: 'food-budget', categoryId: 'food', categoryName: '餐饮', amountCents: 100000 })],
    })
    const wrapper = await page()
    const budget = flat(wrapper.findComponent(BudgetStats))
    expect(budget).toContain('未设总预算')
    expect(budget).toContain('分类预算未超支')
    expect(budget).not.toContain('总预算已用')
    expect(budget).not.toContain('预计月底支出')
  })

  test('预算加载失败不阻断统计，并可单独重试', async () => {
    vi.mocked(queries.budgets).mockRejectedValueOnce(new Error('offline'))
    const wrapper = await page()
    const budget = wrapper.findComponent(BudgetStats)
    expect(flat(budget)).toContain('预算暂时无法加载')
    expect(flat(wrapper.findComponent(CategoryStats))).toContain('支出分类占比')
    expect(flat(wrapper.findComponent(StatsOverview))).toContain('30.00')
    await budget.find('button').trigger('click')
    await flushPromises()
    expect(flat(budget)).toContain('设置预算')
    expect(queries.stats).toHaveBeenCalledTimes(1)
  })
})

describe('每日与星期', () => {
  test('点击、方向键与日期选择框更新当天收支，维持一个可聚焦柱形', async () => {
    const wrapper = mount(DailyStats, { props: { stats: makeStats(), side: 'expense' }, attachTo: document.body })
    wrappers.push(wrapper)
    const columns = wrapper.findAll('[aria-controls="stats-day-detail"]')
    await columns[0]!.trigger('click')
    expect(wrapper.find('#stats-day-detail').text()).toContain('结余+40.00')
    await columns[0]!.trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.find('#stats-day-detail').text()).toContain('结余−20.00')
    expect(document.activeElement).toBe(columns[1]!.element)
    expect(wrapper.findAll('[aria-controls="stats-day-detail"][tabindex="0"]')).toHaveLength(1)
    await wrapper.find('[aria-label="查看日期"]').setValue('2026-03-03')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('支出0.00')
    expect(flat(wrapper)).toContain('无支出天数13 天')
    expect(flat(wrapper)).toContain('最长连续无支出13 天')
    await wrapper.setProps({ side: 'income' })
    expect(flat(wrapper)).toContain('每日收入')
    expect(flat(wrapper)).not.toContain('无支出天数')
  })

  test('未来月份没有消费习惯与虚假的零消费天数，已记录金额仍可查看', async () => {
    const wrapper = mount(DailyStats, { props: { stats: makeStats('2026-04'), side: 'expense' } })
    wrappers.push(wrapper)
    expect(flat(wrapper)).toContain('月份未开始，暂无天数统计')
    expect(flat(wrapper)).not.toContain('无支出天数')
    await wrapper.find('[aria-label="查看日期"]').setValue('2026-04-02')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('支出20.00')
    expect(flat(wrapper.find('#stats-day-detail'))).toContain('未来日期')
  })

  test('星期图按日均金额而非合计，明细可展开', async () => {
    const wrapper = mount(WeekdayStats, { props: { stats: makeStats(), side: 'expense' } })
    wrappers.push(wrapper)
    expect(wrapper.find('[role="img"]').attributes('aria-label')).toContain('按星期统计支出日均金额')
    expect(flat(wrapper)).toContain('日均 = 合计 ÷ 该星期已过天数')
    await wrapper.find('summary').trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(7)
    expect(flat(wrapper)).toContain('周一')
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
    expect(flat(wrapper)).toContain('2025 年 四月')
    expect(queries.budgets).toHaveBeenCalledTimes(1)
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
    expect(flat(wrapper)).toContain('支出天数')
    expect(flat(wrapper)).not.toContain('本月支出天数')
    expect(flat(wrapper)).not.toContain('本月笔数')
  })

  test('空账簿保留预算入口，不出现 NaN 或虚构的金额', async () => {
    vi.mocked(queries.stats).mockResolvedValue(makeStats('2026-03', 6, []))
    const wrapper = await page()
    expect(flat(wrapper)).toContain('暂无账目')
    expect(flat(wrapper)).toContain('最高月金额 ¥0.00')
    expect(wrapper.findComponent(BudgetStats).find('a').attributes('href')).toBe('/settings')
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
    writeCache('stats:2026-03:6', { month: '2026-03', stats: { totals: { count: 999 } } })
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
