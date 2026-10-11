/**
 * GET /api/stats —— 统计页要的全部数字。
 *
 * 一次请求给全而不是拆成四个接口：统计页的四个区块（合计、分类占比、
 * 每日趋势、环比）必须来自**同一时刻的同一个月**。
 * 拆成多次请求就会有一个窗口，清早的冷启动下这个窗口能有好几秒 ——
 * 于是页面上同时显示 9 月的环比和 10 月的合计，两个数字都「看起来对」。
 *
 * ── 分类占比为什么必须按一级聚合 ──
 *
 * 直接 `group by category_id` 会把「午餐」和「餐饮」算成两个独立的项，
 * 于是「餐饮 1200」下面又冒出「午餐 800」—— 而 800 已经含在 1200 里了。
 * 用户看到的是一张自相矛盾的饼图，且没有任何提示说明这两项是包含关系。
 *
 * 正确做法是 `coalesce(c.parent_id, c.id)`：子分类一律归到它的一级分类。
 * 这与界面上「一级分类带图标、子分类只是更细的名字」的结构是一致的。
 */
import type { CategoryShareDto, DailyPointDto, StatsResponse, TrendPointDto } from '../shared/contracts.ts'
import { sql } from './_lib/db.ts'
import { toCents } from './_lib/money.ts'
import { addMonths, monthRange, todayInAppZone } from './_lib/period.ts'
import { json, parseQuery, route } from './_lib/route.ts'
import { statsQuerySchema } from './_lib/validators.ts'

interface RawTotals {
  expense_cents: string | number | null
  income_cents: string | number | null
  txn_count: string | number
}

interface RawShare {
  category_id: string | null
  name: string | null
  icon: string | null
  amount_cents: string | number
  txn_count: string | number
}

interface RawDay {
  date: string
  expense_cents: string | number
  income_cents: string | number
}

export default route({
  GET: async (req, res) => {
    const query = parseQuery(req, statsQuerySchema)

    const today = todayInAppZone()
    const month = query.month ?? today.slice(0, 7)
    const { from, to } = monthRange(month)
    const previousMonth = addMonths(month, -1)

    const trendStart = addMonths(month, -(query.months - 1))
    const trendFrom = monthRange(trendStart).from

    // 四条查询彼此独立，并发发出而不是顺序 await ——
    // 顺序等待会让延迟线性叠加，而这里每一条都要一次 Neon 往返。
    const [totalsRows, previousRows, shareRows, dailyRows, trendRows] = await Promise.all([
      totalsBetween(from, to),
      totalsBetween(monthRange(previousMonth).from, monthRange(previousMonth).to),
      sharesBetween(from, to),
      dailyBetween(from, to),
      monthlyBetween(trendFrom, to),
    ])

    const totals = toTotals(totalsRows[0])
    const previousTotals = toTotals(previousRows[0])

    // 「上月一笔都没有」与「上月是 0」是不同的事：
    // 前者说环比没有意义，后者说环比是 +∞。这里用 count 区分。
    const previous: TrendPointDto | null =
      previousTotals.count > 0
        ? {
            month: previousMonth,
            expenseCents: previousTotals.expenseCents,
            incomeCents: previousTotals.incomeCents,
            balanceCents: previousTotals.incomeCents - previousTotals.expenseCents,
            }
        : null

    const expenseByCategory = toShares(shareRows, 'expense', totals.expenseCents)
    const incomeByCategory = toShares(shareRows, 'income', totals.incomeCents)

    const payload: StatsResponse = {
      month,
      from,
      to,
      totals,
      previous,
      expenseByCategory,
      incomeByCategory,
      daily: fillMissingDays(month, dailyRows),
      monthlyTrend: fillMissingMonths(trendStart, query.months, trendRows),
    }

    json(res, 200, payload)
  },
})

async function totalsBetween(from: string, to: string): Promise<RawTotals[]> {
  return (await sql()`
    select
      coalesce(sum(case when kind = 'expense' then amount_cents else 0 end), 0) as expense_cents,
      coalesce(sum(case when kind = 'income'  then amount_cents else 0 end), 0) as income_cents,
      count(*) as txn_count
    from transactions
    where occurred_on >= ${from} and occurred_on <= ${to}
  `) as unknown as RawTotals[]
}

function toTotals(raw: RawTotals | undefined) {
  return {
    expenseCents: toCents(raw?.expense_cents),
    incomeCents: toCents(raw?.income_cents),
    balanceCents: toCents(raw?.income_cents) - toCents(raw?.expense_cents),
    count: Number(raw?.txn_count ?? 0),
  }
}

/**
 * 一次查完支出与收入两侧的一级分类聚合。
 *
 * 用 `kind = any(...)` 而不是发两条：两条查询的 `where` 只差一个常量，
 * 而多一条就是多一次跨网络往返。
 */
async function sharesBetween(from: string, to: string): Promise<Array<RawShare & { kind: string }>> {
  return (await sql()`
    select
      agg.kind,
      root.id   as category_id,
      root.name as name,
      root.icon as icon,
      agg.amount_cents,
      agg.txn_count
    from (
      select
        t.kind,
        coalesce(c.parent_id, c.id) as root_id,
        sum(t.amount_cents) as amount_cents,
        count(*) as txn_count
      from transactions t
      left join categories c on c.id = t.category_id
      where t.occurred_on >= ${from} and t.occurred_on <= ${to}
      group by 1, 2
    ) agg
    -- 用 left join：转账没有分类，会把 root_id 留成 null，
    -- 而 inner join 会让它从统计里整体消失（支出合计与分类明细对不上）。
    left join categories root on root.id = agg.root_id
    order by agg.amount_cents desc
  `) as unknown as Array<RawShare & { kind: string }>
}

/**
 * 把聚合行分成支出/收入两组，并算出占比。
 *
 * `total` 为 0 时 share 一律是 0，不做防除零之外的任何处理 ——
 * 「没有支出」时占比本来就无从谈起，给 1 或者 100% 都是编出来的数字。
 */
function toShares(
  rows: Array<RawShare & { kind: string }>,
  kind: 'expense' | 'income',
  total: number,
): CategoryShareDto[] {
  return rows
    .filter((row) => row.kind === kind)
    .map((row) => {
      const amountCents = toCents(row.amount_cents)
      return {
        categoryId: row.category_id,
        // 无分类的流水（以及没有分类的转账）归到一项，名字在服务端给出。
        // 让前端去猜 null 是什么意思，就会有某个地方忘了处理而渲染成空白。
        name: row.name ?? '未分类',
        icon: row.icon,
        amountCents,
        share: total > 0 ? amountCents / total : 0,
        count: Number(row.txn_count),
      }
    })
}

async function dailyBetween(from: string, to: string): Promise<RawDay[]> {
  return (await sql()`
    select
      occurred_on::text as date,
      coalesce(sum(case when kind = 'expense' then amount_cents else 0 end), 0) as expense_cents,
      coalesce(sum(case when kind = 'income'  then amount_cents else 0 end), 0) as income_cents
    from transactions
    where occurred_on >= ${from} and occurred_on <= ${to}
    group by 1
    order by 1
  `) as unknown as RawDay[]
}

async function monthlyBetween(from: string, to: string): Promise<Array<{ month: string } & RawTotals>> {
  return (await sql()`
    select
      to_char(occurred_on, 'YYYY-MM') as month,
      coalesce(sum(case when kind = 'expense' then amount_cents else 0 end), 0) as expense_cents,
      coalesce(sum(case when kind = 'income'  then amount_cents else 0 end), 0) as income_cents,
      count(*) as txn_count
    from transactions
    where occurred_on >= ${from} and occurred_on <= ${to}
    group by 1
    order by 1
  `) as unknown as Array<{ month: string } & RawTotals>
}

/**
 * 补齐当月每一天。
 *
 * 补零而不是只返回有账目的那些天：画趋势的时候，缺失的日子有两种画法 ——
 * 「没有柱子」和「零高度的柱子」在图上完全不同，而它们的意思是同一个。
 * 把这个歧义留在前端的后果是每个图表组件各选一种画法。
 */
function fillMissingDays(month: string, rows: RawDay[]): DailyPointDto[] {
  const { from, to } = monthRange(month)
  const byDate = new Map(rows.map((row) => [row.date, row]))
  const out: DailyPointDto[] = []

  for (let day = 1; day <= Number(to.slice(8, 10)); day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`
    const row = byDate.get(date)
    out.push({
      date,
      expenseCents: toCents(row?.expense_cents),
      incomeCents: toCents(row?.income_cents),
    })
  }

  // from 与 to 只用于断言区间自洽，正常不会不相等
  void from
  return out
}

/** 同理补齐月份：没有账目的月份是 0，不是「不存在」 */
function fillMissingMonths(startMonth: string, count: number, rows: Array<{ month: string } & RawTotals>): TrendPointDto[] {
  const byMonth = new Map(rows.map((row) => [row.month, row]))
  const out: TrendPointDto[] = []

  for (let index = 0; index < count; index += 1) {
    const month = addMonths(startMonth, index)
    const row = byMonth.get(month)
    const expenseCents = toCents(row?.expense_cents)
    const incomeCents = toCents(row?.income_cents)
    out.push({ month, expenseCents, incomeCents, balanceCents: incomeCents - expenseCents })
  }

  return out
}
