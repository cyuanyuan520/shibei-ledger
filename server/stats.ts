/** 金额、分类、笔数与最大单笔金额来自同一次数据库聚合。 */
import type { TransactionKind } from '../shared/domain.ts'
import { sql } from './_lib/db.ts'
import { toCents } from './_lib/money.ts'
import { addMonths, monthRange, todayInAppZone } from './_lib/period.ts'
import { json, parseQuery, route } from './_lib/route.ts'
import { buildStats, type StatsGroup } from './_lib/stats.ts'
import { statsQuerySchema } from './_lib/validators.ts'

interface RawGroup {
  month: string
  date: string
  kind: TransactionKind
  category_id: string | null
  category_name: string | null
  category_icon: string | null
  amount_cents: string | number
  txn_count: string | number
  maximum_cents: string | number
  small_cents: string | number
}

export default route({
  GET: async (req, res) => {
    const query = parseQuery(req, statsQuerySchema)
    const today = todayInAppZone()
    const month = query.month ?? today.slice(0, 7)
    const trendStart = addMonths(month, -(query.months - 1))
    const groups = await loadGroups(monthRange(trendStart).from, monthRange(month).to)
    json(res, 200, buildStats(groups, month, query.months, today))
  },
})

async function loadGroups(from: string, to: string): Promise<StatsGroup[]> {
  const rows = (await sql()`
    select
      to_char(t.occurred_on, 'YYYY-MM') as month,
      t.occurred_on::text as date,
      t.kind,
      coalesce(c.parent_id, c.id) as category_id,
      root.name as category_name,
      root.icon as category_icon,
      sum(t.amount_cents) as amount_cents,
      count(*) as txn_count,
      max(t.amount_cents) as maximum_cents,
      sum(case when t.kind = 'expense' and t.amount_cents <= 2000 then t.amount_cents else 0 end) as small_cents
    from transactions t
    left join categories c on c.id = t.category_id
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
    maximumCents: toCents(row.maximum_cents),
    smallCents: toCents(row.small_cents),
  }))
}
