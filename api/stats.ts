/**
 * GET /api/stats —— 统计页要的全部数字。
 *
 * ── 为什么是**一条**查询 ──
 *
 * 第一版是五条并发查询（合计 / 上月 / 分类占比 / 每日 / 趋势）。
 * 它们看起来是「同时」发出的，但 neon-http 驱动下每条 `sql\`\`` 都是
 * **一次独立的 HTTP 请求 = 一个独立的自动提交事务**。
 * 五条之间有一个窗口，冷启动或慢查询时能到秒级。
 *
 * 落在窗口里的一笔新流水会让每日之和 ≠ 月合计、占比的分子与分母错位 ——
 * 而两组数字都印在同一张屏幕上，都「看起来对」，且没有任何提示。
 * 集成测试里「每日之和必须等于月合计」那条断言把这当成不变量，
 * 而它只在没有并发写入时成立。
 *
 * 现在只有一条查询：按 (月, 日, 收支, 一级分类) 聚合一次，
 * 五个视图全部从**同一个结果集**里算。
 *
 * 代价是把聚合从 SQL 搬到了 JS。值得 —— 行数是有界的（天数 × 收支 × 常用分类），
 * 一笔流水只贡献一个分组，而换来的是「同一屏上的数字互相自洽」这个性质
 * 从「通常成立」变成了**结构上必然成立**。
 *
 * ── 分类占比必须按一级聚合 ──
 *
 * 直接按 category_id 分组会把「午餐」和「餐饮」算成两个独立的项，
 * 于是「餐饮 1200」下面又冒出「午餐 800」—— 而 800 已经含在 1200 里了。
 * 用户看到的是一张自相矛盾的图，且没有任何提示说明这两项是包含关系。
 *
 * 所以 SQL 里就用 `coalesce(c.parent_id, c.id)` 归到一级。
 */
import type {
  CategoryShareDto,
  DailyPointDto,
  StatsResponse,
  TrendPointDto,
} from '../shared/contracts.ts'
import { sql } from './_lib/db.ts'
import { toCents } from './_lib/money.ts'
import { addMonths, elapsedDaysInMonth, monthRange, todayInAppZone } from './_lib/period.ts'
import { json, parseQuery, route } from './_lib/route.ts'
import { statsQuerySchema } from './_lib/validators.ts'

interface RawGroup {
  month: string
  date: string
  kind: string
  category_id: string | null
  category_name: string | null
  category_icon: string | null
  amount_cents: string | number
  txn_count: string | number
}

/** 聚合后的一行。金额已经转成 number，不再经过驱动往返。 */
interface Group {
  month: string
  date: string
  kind: string
  categoryId: string | null
  categoryName: string | null
  categoryIcon: string | null
  amountCents: number
  count: number
}

export default route({
  GET: async (req, res) => {
    const query = parseQuery(req, statsQuerySchema)

    const today = todayInAppZone()
    const month = query.month ?? today.slice(0, 7)
    const { from, to } = monthRange(month)
    const previousMonth = addMonths(month, -1)
    const previousRange = monthRange(previousMonth)

    const trendStart = addMonths(month, -(query.months - 1))
    const trendFrom = monthRange(trendStart).from

    const groups = await loadGroups(trendFrom, to)

    const totals = totalsOf(groups, from, to)
    const previousTotals = totalsOf(groups, previousRange.from, previousRange.to)

    // 「上月一笔都没有」与「上月是 0」是不同的事：
    // 前者说环比没有意义，后者说环比是 +∞。
    //
    // ★ 判定用「发生了收支的条数」而不是总条数。
    //   总条数含转账，而转账不进支出与收入 —— 上月只留一笔转账时，
    //   按总条数会认为「有上月」，于是界面上说「上月支出从 0 变成 X」，
    //   而有上月参考；按收支条数则说「无法比较」，那才是实话。
    const previous: TrendPointDto | null =
      previousTotals.entryCount > 0
        ? {
            month: previousMonth,
            expenseCents: previousTotals.expenseCents,
            incomeCents: previousTotals.incomeCents,
            balanceCents: previousTotals.incomeCents - previousTotals.expenseCents,
          }
        : null

    const payload: StatsResponse = {
      month,
      from,
      to,
      totals: {
        expenseCents: totals.expenseCents,
        incomeCents: totals.incomeCents,
        balanceCents: totals.incomeCents - totals.expenseCents,
        count: totals.count,
      },
      previous,
      // 日均与概览用同一个分母（见 period.ts 的 elapsedDaysInMonth）
      averageDailyExpenseCents: Math.round(
        totals.expenseCents / Math.max(1, elapsedDaysInMonth(month, today)),
      ),
      expenseByCategory: sharesOf(groups, from, to, 'expense', totals.expenseCents),
      incomeByCategory: sharesOf(groups, from, to, 'income', totals.incomeCents),
      daily: fillDays(month, groups, from, to),
      monthlyTrend: fillMonths(trendStart, query.months, groups),
    }

    json(res, 200, payload)
  },
})

/**
 * 一次查出趋势窗口内全部需要的聚合。
 *
 * 分组键里带上了分类名与图标：它们由 `category_id` 函数决定，
 * 所以不会把行数拆多，却能省掉 JS 侧再查一次分类表。
 */
async function loadGroups(from: string, to: string): Promise<Group[]> {
  const rows = (await sql()`
    select
      to_char(t.occurred_on, 'YYYY-MM') as month,
      t.occurred_on::text as date,
      t.kind,
      coalesce(c.parent_id, c.id) as category_id,
      root.name as category_name,
      root.icon as category_icon,
      sum(t.amount_cents) as amount_cents,
      count(*) as txn_count
    from transactions t
    left join categories c on c.id = t.category_id
    -- 用 left join：转账与未分类流水没有分类，inner join 会让它们
    -- 从统计里整体消失（于是「笔数」与「分类明细」对不上）。
    left join categories root on root.id = coalesce(c.parent_id, c.id)
    where t.occurred_on >= ${from} and t.occurred_on <= ${to}
    group by 1, 2, 3, 4, 5, 6
    order by 2, 3
  `) as unknown as RawGroup[]

  return rows.map((row) => ({
    month: row.month,
    date: row.date,
    kind: row.kind,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryIcon: row.category_icon,
    amountCents: toCents(row.amount_cents),
    count: Number(row.txn_count),
  }))
}

interface Totals {
  expenseCents: number
  incomeCents: number
  /** 含转账的总条数 —— 界面上「本月笔数」用它 */
  count: number
  /** 只含支出与收入的条数 —— 判断「有没有可比数据」用它 */
  entryCount: number
}

function totalsOf(groups: Group[], from: string, to: string): Totals {
  const totals: Totals = { expenseCents: 0, incomeCents: 0, count: 0, entryCount: 0 }

  for (const group of groups) {
    if (group.date < from || group.date > to) continue
    totals.count += group.count
    if (group.kind === 'expense') {
      totals.expenseCents += group.amountCents
      totals.entryCount += group.count
    } else if (group.kind === 'income') {
      totals.incomeCents += group.amountCents
      totals.entryCount += group.count
    }
  }

  return totals
}

/**
 * 把聚合行分成支出/收入两组，并算出占比。
 *
 * `total` 为 0 时 share 一律是 0 —— 「没有支出」时占比本来就无从谈起，
 * 给 1 或者 100% 都是编出来的数字。
 */
function sharesOf(
  groups: Group[],
  from: string,
  to: string,
  kind: 'expense' | 'income',
  total: number,
): CategoryShareDto[] {
  const byCategory = new Map<string, CategoryShareDto>()

  for (const group of groups) {
    if (group.kind !== kind || group.date < from || group.date > to) continue

    // 无分类的流水（含没有分类的转账）归到一项，名字在服务端给出 ——
    // 让前端去猜 null 是什么意思，就会有某个地方忘了处理而渲染成空白。
    const key = group.categoryId ?? '\u0000none'
    const existing = byCategory.get(key)

    if (existing) {
      existing.amountCents += group.amountCents
      existing.count += group.count
    } else {
      byCategory.set(key, {
        categoryId: group.categoryId,
        name: group.categoryName ?? '未分类',
        icon: group.categoryIcon,
        amountCents: group.amountCents,
        share: 0,
        count: group.count,
      })
    }
  }

  return [...byCategory.values()]
    .map((item) => ({ ...item, share: total > 0 ? item.amountCents / total : 0 }))
    .sort((a, b) => b.amountCents - a.amountCents)
}

/**
 * 补齐当月每一天。
 *
 * 补零而不是只返回有账目的那些天：画趋势的时候，缺失的日子有两种画法 ——
 * 「没有柱子」和「零高度的柱子」在图上完全不同，而它们的意思是同一个。
 * 把这个歧义留在前端的后果是每个图表组件各选一种画法。
 */
function fillDays(month: string, groups: Group[], from: string, to: string): DailyPointDto[] {
  const expense = new Map<string, number>()
  const income = new Map<string, number>()

  for (const group of groups) {
    if (group.date < from || group.date > to) continue
    const target = group.kind === 'expense' ? expense : group.kind === 'income' ? income : null
    if (target === null) continue
    target.set(group.date, (target.get(group.date) ?? 0) + group.amountCents)
  }

  const dayCount = Number(to.slice(8, 10))
  const out: DailyPointDto[] = []

  for (let day = 1; day <= dayCount; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`
    out.push({
      date,
      expenseCents: expense.get(date) ?? 0,
      incomeCents: income.get(date) ?? 0,
    })
  }

  return out
}

/** 同理补齐月份：没有账目的月份是 0，不是「不存在」 */
function fillMonths(startMonth: string, count: number, groups: Group[]): TrendPointDto[] {
  const expense = new Map<string, number>()
  const income = new Map<string, number>()

  for (const group of groups) {
    const target = group.kind === 'expense' ? expense : group.kind === 'income' ? income : null
    if (target === null) continue
    target.set(group.month, (target.get(group.month) ?? 0) + group.amountCents)
  }

  const out: TrendPointDto[] = []
  for (let index = 0; index < count; index += 1) {
    const month = addMonths(startMonth, index)
    const expenseCents = expense.get(month) ?? 0
    const incomeCents = income.get(month) ?? 0
    out.push({ month, expenseCents, incomeCents, balanceCents: incomeCents - expenseCents })
  }

  return out
}
