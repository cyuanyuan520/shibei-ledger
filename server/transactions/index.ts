/** 流水列表与新建，由服务端统一计算按日分组与合计。 */
import type { DayGroupDto, TransactionDto, TransactionListResponse } from '../../shared/contracts.ts'
import { transactions } from '../../db/schema.ts'
import { db } from '../_lib/db.ts'
import { monthRange, todayInAppTimeZone } from '../_lib/period.ts'
import { loadTransaction, loadTransactions, type TransactionFilter } from '../_lib/queries.ts'
import { ApiError, json, parseBody, parseQuery, route } from '../_lib/route.ts'
import { transactionCreateSchema, transactionQuerySchema } from '../_lib/validators.ts'

/** 按日分组；倒序分页未完整加载的最早日期标记为 partial。 */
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
      // 合计仅覆盖返回记录，区间全量合计由 summary 提供。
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
        id: input.id,
        kind: input.kind,
        amountCents: input.amountCents,
        occurredOn: input.occurredOn,
        categoryId: input.kind === 'transfer' ? null : (input.categoryId ?? null),
        accountId: input.accountId ?? null,
        toAccountId: input.kind === 'transfer' ? (input.toAccountId ?? null) : null,
        note: input.note,
      })
      .onConflictDoNothing({ target: transactions.id })
      .returning({ id: transactions.id })

    // 客户端先持久化 UUID；成功响应丢失后重试仍返回原账目。
    if (!created && !input.id) throw new ApiError(500, '账目写入失败', 'insert_failed')

    // 回读完整 DTO，供客户端直接使用。
    const dto = await loadTransaction(created?.id ?? input.id!)
    if (!dto) throw new ApiError(500, '账目写入失败', 'insert_failed')
    json(res, created ? 201 : 200, { transaction: dto })
  },
})
