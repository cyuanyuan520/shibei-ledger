/**
 * /api/transactions —— 流水列表（按日分组）与新建。
 *
 * 分组在服务端做，因为「日结」是账簿的结构而不是展示细节：
 * 界面上每天末尾要画一道双横线并写当日合计，那是账页的组成部分。
 * 让每个客户端各自分组，等于把一条业务规则复制到所有客户端。
 */
import type { DayGroupDto, TransactionDto, TransactionListResponse } from '../../shared/contracts.ts'
import { transactions } from '../../db/schema.ts'
import { db } from '../_lib/db.ts'
import { monthRange, todayInAppTimeZone } from '../_lib/period.ts'
import { loadTransaction, loadTransactions, type TransactionFilter } from '../_lib/queries.ts'
import { ApiError, json, parseBody, parseQuery, route } from '../_lib/route.ts'
import { transactionCreateSchema, transactionQuerySchema } from '../_lib/validators.ts'

/**
 * 把流水按日折叠成账簿的日结结构。
 *
 * `hasMore` 用来标记**最后一个日结是不完整的**：limit 按日期倒序截断，
 * 被砍掉的一定是窗口里最早那一天的一部分，也就是最后那个分组。
 * 前端据此不画日计的双横线 —— 把半天写成「已结清」是让纸说谎。
 */
export function groupByDay(items: TransactionDto[], hasMore: boolean): DayGroupDto[] {
  const days: DayGroupDto[] = []
  let current: DayGroupDto | undefined

  for (const item of items) {
    if (!current || current.date !== item.occurredOn) {
      current = {
        date: item.occurredOn,
        expenseCents: 0,
        incomeCents: 0,
        items: [],
        partial: false,
      }
      days.push(current)
    }
    current.items.push(item)
    if (item.kind === 'expense') current.expenseCents += item.amountCents
    else if (item.kind === 'income') current.incomeCents += item.amountCents
    // 转账两边相抵，既不计入支出也不计入收入，所以这里没有分支
  }

  const last = days[days.length - 1]
  if (hasMore && last) last.partial = true

  return days
}

export default route({
  GET: async (req, res) => {
    const query = parseQuery(req, transactionQuerySchema)

    let from: string
    let to: string

    if (query.month) {
      ;({ from, to } = monthRange(query.month))
    } else if (query.from && query.to) {
      from = query.from
      to = query.to
    } else {
      // 缺省给当月。客户端应该总是显式传月份 —— 它才知道用户的时区。
      const today = todayInAppTimeZone(process.env.APP_TIME_ZONE ?? 'Asia/Shanghai')
      ;({ from, to } = monthRange(today.slice(0, 7)))
    }

    if (from > to) {
      throw new ApiError(400, '起始日期不能晚于结束日期', 'invalid_range')
    }

    const filter: TransactionFilter = { from, to, limit: query.limit }
    if (query.categoryId) filter.categoryId = query.categoryId
    if (query.accountId) filter.accountId = query.accountId

    const { items, totalCount } = await loadTransactions(filter)
    const hasMore = totalCount > items.length
    const days = groupByDay(items, hasMore)

    const expenseCents = items.reduce((s, i) => (i.kind === 'expense' ? s + i.amountCents : s), 0)
    const incomeCents = items.reduce((s, i) => (i.kind === 'income' ? s + i.amountCents : s), 0)

    const payload: TransactionListResponse = {
      from,
      to,
      limit: query.limit,
      hasMore,
      totalCount,
      // 刻意不是区间全量：它只覆盖本次返回的窗口，与 totalCount 一起交给前端，
      // 让界面能诚实地说明「这是前 500 笔的合计」。区间全量在 /api/summary。
      totals: {
        expenseCents,
        incomeCents,
        balanceCents: incomeCents - expenseCents,
        count: items.length,
      },
      days,
    }

    json(res, 200, payload)
  },

  POST: async (req, res) => {
    const input = parseBody(req, transactionCreateSchema)

    // nullish → null：让 CHECK 约束看到的是明确的 NULL 而不是 undefined
    const [created] = await db()
      .insert(transactions)
      .values({
        kind: input.kind,
        amountCents: input.amountCents,
        occurredOn: input.occurredOn,
        categoryId: input.kind === 'transfer' ? null : (input.categoryId ?? null),
        accountId: input.accountId ?? null,
        toAccountId: input.kind === 'transfer' ? (input.toAccountId ?? null) : null,
        note: input.note,
      })
      .returning({ id: transactions.id })

    if (!created) throw new ApiError(500, '账目写入失败', 'insert_failed')

    // 回读完整 DTO：让前端能直接把这笔插进列表，不必再多一次往返。
    // 在 Neon 冷启动可能 >3s 的前提下，省一次往返是实打实的。
    const dto = await loadTransaction(created.id)
    json(res, 201, { transaction: dto })
  },
})
