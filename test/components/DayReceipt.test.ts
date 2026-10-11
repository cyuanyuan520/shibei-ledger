// @vitest-environment happy-dom
//
// ★ 显式声明 DOM 环境。
//   这是唯一一个真正挂载组件的测试（其余都是纯逻辑）。
//   写出来之后，整个测试套件对环境的依赖就全部是显式的 ——
//   不管全局默认是什么、命令行有没有传 --environment，结果都一样。

/**
 * 账簿的一天（日结）。
 *
 * ── 这个文件的来历 ──
 *
 * 它存在的直接原因是 Gate 3 抓到的一个 P0：
 *
 *   DayReceipt 里写着 `const dayExpense = props.group.expenseCents`。
 *
 * 父组件用 `v-for` + `:key="group.date"` 渲染它，所以同一天的分组实例是
 * **被复用而不是重建**的，那个常量于是停在首次渲染的值上。
 *
 * 界面不报错、不空白、不闪烁，只是安静地显示一个旧数字：用户今天先记 ¥50
 * 再记 ¥20，列表两行加起来 70，日计写 50，而页头的月结算写 70。
 *
 * 它活过了整个 Phase 3 与 58 项端到端测试，因为**那 58 项打的是 HTTP**，
 * 结构上看不到前端内部的响应式契约。修好之后，这个文件就是它不再回来的保证。
 *
 * 下面第一条用例（props 变化必须反映到 DOM）是那条回归；
 * 第二条用的是同一条 bug 的另一种表述 —— 「日计必须等于它上面各行的和」，
 * 它不依赖任何实现细节，只是把账簿的记账规则写成断言。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, test } from 'vitest'
import DayReceipt from '@/components/DayReceipt.vue'
import type { DayGroupDto, TransactionDto } from '@shared/contracts'

/** 造一笔最小可渲染的流水。只填渲染真正会读到的字段。 */
function txn(id: string, amountCents: number, kind: TransactionDto['kind'] = 'expense'): TransactionDto {
  return {
    id,
    kind,
    amountCents,
    occurredOn: '2026-10-14',
    note: '',
    categoryId: 'c1',
    categoryName: kind === 'transfer' ? null : '午餐',
    parentCategoryId: 'p1',
    parentCategoryName: '餐饮',
    categoryIcon: kind === 'transfer' ? null : 'UtensilsCrossed',
    accountId: 'a1',
    accountName: '微信钱包',
    toAccountId: kind === 'transfer' ? 'a2' : null,
    toAccountName: kind === 'transfer' ? '支付宝' : null,
    recurringRuleId: null,
    createdAt: '2026-10-14T02:00:00.000Z',
  }
}

/**
 * 造一个日结。
 *
 * `expenseCents` / `incomeCents` 由传入的金额**算出来**，而不是手写 ——
 * 手写的话测试自己就可能造出一个服务端永远不会返回的不自洽数据，
 * 于是它验的就不是真实契约了。
 */
function makeGroup(amounts: number[], options: { kind?: TransactionDto['kind']; partial?: boolean } = {}): DayGroupDto {
  const kind = options.kind ?? 'expense'
  const items = amounts.map((cents, i) => txn(`t${i}`, cents, kind))
  const expense = kind === 'expense' ? amounts.reduce((a, b) => a + b, 0) : 0
  const income = kind === 'income' ? amounts.reduce((a, b) => a + b, 0) : 0
  return {
    date: '2026-10-14',
    expenseCents: expense,
    incomeCents: income,
    items,
    partial: options.partial ?? false,
  }
}

/** 页面上的全部文字，用于「某个数字出现了没有」这类断言 */
const textOf = (wrapper: ReturnType<typeof mount>): string => wrapper.text()

/**
 * 从 DOM 里把「行上的支出金额」与「日计的金额」分别读出来。
 *
 * 刻意从渲染结果读而不是读 props：这些测试要验的正是
 * 「props 里的数字有没有真的走到屏幕上」。
 *
 * 日计那一格用 `data-slot="day-total"` 定位，而不是猜「最后一个 .num」——
 * 靠顺序猜会让测试在版面一变时就静默读错数字，而它是用来当保证的，
 * 不能自己先变得不可靠。
 *
 * 支出金额用的是 U+2212 减号（见 src/lib/money.ts），不是 ASCII 连字符。
 * 转账行刻意**不带**符号，所以下面用「带减号的行」来识别支出，
 * 而不是「所有行」—— 否则转账会被算进日计，而日计本来就不含它。
 */
function readRendered(wrapper: ReturnType<typeof mount>): {
  /** 当天所有支出行的绝对值之和（单位：分） */
  expenseRowSumCents: number
  /** 日计显示的值（支出为负、无支出为 0） */
  dayTotalCents: number | null
} {
  const dayTotalEl = wrapper.find('[data-slot="day-total"]')
  const dayTotalText = dayTotalEl.exists() ? dayTotalEl.text().trim() : ''
  const dayTotalCents = parseAmount(dayTotalText)

  let expenseRowSumCents = 0
  for (const el of wrapper.findAll('.num')) {
    if (dayTotalEl.exists() && el.element === dayTotalEl.element) continue
    const text = el.text().trim()
    // 只算带减号的行 —— 那是支出
    if (!text.startsWith('\u2212')) continue
    const value = parseAmount(text)
    if (value !== null) expenseRowSumCents += Math.abs(value)
  }

  return { expenseRowSumCents, dayTotalCents }
}

/** "−50.00" / "+50.00" / "50.00" → 带符号的整数分；认不出来返回 null */
function parseAmount(text: string): number | null {
  const match = text.match(/^(\u2212|\+)?([\d,]+\.\d{2})$/)
  if (!match) return null
  const value = Math.round(Number.parseFloat(match[2].replace(/,/g, '')) * 100)
  return match[1] === '\u2212' ? -value : value
}

describe('DayReceipt 的响应式契约', () => {
  test('props 变化必须反映到 DOM（同 key 复用时最容易漏掉的一条）', async () => {
    const wrapper = mount(DayReceipt, { props: { group: makeGroup([5000]) } })
    expect(wrapper.find('[data-slot="day-total"]').text().trim()).toBe('\u221250.00')

    // 这一天又多了一笔 ¥20。父组件的 v-for :key 用的是 date，
    // 所以这份 group 换掉之后，DayReceipt 实例是**被复用**的。
    // 如果日计被写成了 `const dayExpense = props.group.expenseCents`，
    // 这一句就会停在 −50.00 上 —— 而它不会报错、不会空白，只是显示一个旧数字。
    await wrapper.setProps({ group: makeGroup([5000, 2000]) })

    expect(wrapper.find('[data-slot="day-total"]').text().trim()).toBe('\u221270.00')
  })

  test('日计等于它上面各行的和（账簿的记账规则本身）', async () => {
    const wrapper = mount(DayReceipt, { props: { group: makeGroup([3200, 1800, 1150]) } })
    const { expenseRowSumCents, dayTotalCents } = readRendered(wrapper)

    expect(expenseRowSumCents).toBe(6150)
    expect(dayTotalCents).toBe(-6150) // 支出带减号
  })

  test('连续多次更新之后仍然对得上', async () => {
    const wrapper = mount(DayReceipt, { props: { group: makeGroup([1000]) } })

    for (const amounts of [[1000, 500], [1000, 500, 250], [1000, 500, 250, 9999]]) {
      await wrapper.setProps({ group: makeGroup(amounts) })
      const { expenseRowSumCents, dayTotalCents } = readRendered(wrapper)
      const expected = amounts.reduce((a, b) => a + b, 0)
      expect(expenseRowSumCents).toBe(expected)
      expect(dayTotalCents).toBe(-expected)
    }
  })

  test('收入单独显示，且不会被算进支出的日计', async () => {
    const group = makeGroup([5000])
    group.incomeCents = 1850000
    group.items.push(txn('income-1', 1850000, 'income'))

    const wrapper = mount(DayReceipt, { props: { group } })
    expect(textOf(wrapper)).toContain('18,500.00')
    expect(textOf(wrapper)).toContain('50.00')

    // 日计只反映支出
    expect(readRendered(wrapper).dayTotalCents).toBe(-5000)
  })
})

describe('DayReceipt 的结算规则', () => {
  test('被截断的那一天不画结算线 —— 那是一个不完整的全天合计', async () => {
    // 「把不完整的数字画成已结清」等于让纸说谎，比不显示更糟。
    const wrapper = mount(DayReceipt, { props: { group: makeGroup([5000], { partial: true }) } })

    expect(wrapper.find('.rule-double').exists()).toBe(false)
    expect(textOf(wrapper)).toContain('未全部显示')
  })

  test('完整的一天画结算线', () => {
    const wrapper = mount(DayReceipt, { props: { group: makeGroup([5000]) } })
    expect(wrapper.find('.rule-double').exists()).toBe(true)
  })
})

describe('DayReceipt 的形制', () => {
  test('日期栏显示不补零的日号与星期', () => {
    const wrapper = mount(DayReceipt, { props: { group: makeGroup([100]) } })
    expect(textOf(wrapper)).toContain('14')
    expect(textOf(wrapper)).toContain('三')
  })

  test('转账行不带正负号，且不计入日计', async () => {
    // 转账既不是收入也不是支出。一个 +500.00 会被读成「这笔钱进来了」，
    // 而它其实只是从储蓄卡挪到了支付宝。
    // 而且日计里刻意不含转账 —— 带符号的转账行是
    // 「上面几行加起来 ≠ 下面这个数」的又一个来源。
    const group = makeGroup([30000], { kind: 'transfer' })
    const wrapper = mount(DayReceipt, { props: { group } })

    expect(textOf(wrapper)).toContain('300.00')
    expect(textOf(wrapper)).not.toContain('+300.00')

    const { expenseRowSumCents, dayTotalCents } = readRendered(wrapper)
    expect(expenseRowSumCents).toBe(0)
    expect(dayTotalCents).toBe(0)
  })

  test('流水行显示「账户 · 备注」两段信息', () => {
    const group = makeGroup([3200])
    group.items[0].note = '和同事一起吃'

    const wrapper = mount(DayReceipt, { props: { group } })
    expect(textOf(wrapper)).toContain('微信钱包')
    expect(textOf(wrapper)).toContain('和同事一起吃')
  })

  test('转账行的次级信息是「转出 → 转入」', () => {
    const wrapper = mount(DayReceipt, { props: { group: makeGroup([100], { kind: 'transfer' }) } })
    expect(textOf(wrapper)).toContain('微信钱包')
    expect(textOf(wrapper)).toContain('支付宝')
  })
})
