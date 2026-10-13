/** 月度收支、结余、日均与最近账目，收支合计由服务端查询计算。 */
import type { SummaryResponse } from '../shared/contracts.ts'
import { sql } from './_lib/db.ts'
import { toCents } from './_lib/money.ts'
import { monthRange, todayInAppZone, elapsedDaysInMonth } from './_lib/period.ts'
import { loadTransactions } from './_lib/queries.ts'
import { json, parseQuery, route } from './_lib/route.ts'
import { summaryQuerySchema } from './_lib/validators.ts'

interface RawTotals {
  expense_cents: string | number | null
  income_cents: string | number | null
  txn_count: string | number
}

export default route({
  GET: async (req, res) => {
    const query = parseQuery(req, summaryQuerySchema)

    const today = todayInAppZone()
    const month = query.month ?? today.slice(0, 7)
    const { from, to } = monthRange(month)

    const [raw] = (await sql()`
      select
        coalesce(sum(case when kind = 'expense' then amount_cents else 0 end), 0) as expense_cents,
        coalesce(sum(case when kind = 'income'  then amount_cents else 0 end), 0) as income_cents,
        count(*) as txn_count
      from transactions
      where occurred_on >= ${from} and occurred_on <= ${to}
    `) as unknown as RawTotals[]

    const expenseCents = toCents(raw?.expense_cents)
    const incomeCents = toCents(raw?.income_cents)
    const count = Number(raw?.txn_count ?? 0)

    // 日均分母与 stats 共用，本月按已过天数，历史月按整月天数。
    const daysElapsed = elapsedDaysInMonth(month, today)
    const averageDailyExpenseCents =
      daysElapsed > 0 ? Math.round(expenseCents / daysElapsed) : 0

    const recent =
      query.recent > 0
        ? (await loadTransactions({ from, to, limit: query.recent })).items
        : []

    const payload: SummaryResponse = {
      month,
      from,
      to,
      totals: {
        expenseCents,
        incomeCents,
        balanceCents: incomeCents - expenseCents,
        count,
      },
      averageDailyExpenseCents,
      recent,
    }

    json(res, 200, payload)
  },
})
