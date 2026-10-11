/**
 * GET /api/summary —— 月度结算。
 *
 * 概览页要的东西：本期支出、收入、结余，日均支出，以及最近几笔。
 *
 * 聚合用一条 SQL 而不是把流水拉回来在 JS 里加：
 * 一来省带宽，二来避免「前端算的和对不上」这类无解的争议 ——
 * 合计只有服务端算的那一个版本。
 */
import type { SummaryResponse } from '../shared/contracts.ts'
import { sql } from './_lib/db.ts'
import { toCents } from './_lib/money.ts'
import { monthRange, todayInAppTimeZone } from './_lib/period.ts'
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

    const today = todayInAppTimeZone(process.env.APP_TIME_ZONE ?? 'Asia/Shanghai')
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

    // 日均按「这个月已经过了几天」算，而不是按整月天数 ——
    // 8 月 3 号那天看到「日均 12 元」是没有意义的，看到「日均 340 元」才有用。
    const daysElapsed = isCurrentMonth(month, today) ? Number(today.slice(8, 10)) : daysInMonth(month)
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

function isCurrentMonth(month: string, today: string): boolean {
  return month === today.slice(0, 7)
}

function daysInMonth(month: string): number {
  const year = Number.parseInt(month.slice(0, 4), 10)
  const m = Number.parseInt(month.slice(5, 7), 10)
  return new Date(Date.UTC(year, m, 0)).getUTCDate()
}
