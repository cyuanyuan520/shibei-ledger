/** 修改与删除账户；删除时解除非转账流水引用并移除关联转账。 */
import { and, eq, ne, or } from 'drizzle-orm'
import { accounts, transactions } from '../../db/schema.ts'
import { db, isReferenceViolation, sql } from '../_lib/db.ts'
import { toCents } from '../_lib/money.ts'
import { loadAccount } from '../_lib/queries.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { accountUpdateSchema, pathId } from '../_lib/validators.ts'

export default route({
  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, accountUpdateSchema)

    const [existing] = await db()
      .select({
        id: accounts.id,
        name: accounts.name,
        initialBalanceCents: accounts.initialBalanceCents,
      })
      .from(accounts)
      .where(eq(accounts.id, id))

    if (!existing) throw new ApiError(404, '账户不存在', 'account_not_found')

    const patch: Partial<typeof accounts.$inferInsert> = { updatedAt: new Date() }
    if (input.name !== undefined) patch.name = input.name
    if (input.kind !== undefined) patch.kind = input.kind
    if (input.icon !== undefined) patch.icon = input.icon
    if (input.initialBalanceCents !== undefined) {
      patch.initialBalanceCents = input.initialBalanceCents
    }
    if (input.balanceCents !== undefined) {
      const initial = input.initialBalanceCents ?? existing.initialBalanceCents
      const [deltaRow] = (await sql()`
        select coalesce(sum(
          case
            when t.kind = 'income'   and t.account_id    = ${id} then  t.amount_cents
            when t.kind = 'expense'  and t.account_id    = ${id} then -t.amount_cents
            when t.kind = 'transfer' and t.to_account_id = ${id} then  t.amount_cents
            when t.kind = 'transfer' and t.account_id    = ${id} then -t.amount_cents
            else 0
          end
        ), 0) as delta
        from transactions t
        where t.account_id = ${id} or t.to_account_id = ${id}
      `) as unknown as Array<{ delta: string | number }>
      patch.balanceAdjustmentCents = input.balanceCents - initial - toCents(deltaRow?.delta ?? 0)
    }
    if (input.includeInNetWorth !== undefined) {
      patch.includeInNetWorth = input.includeInNetWorth
    }
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder

    await db().update(accounts).set(patch).where(eq(accounts.id, id))

    // 回读完整资源；并发删除时返回不存在，避免违反非空响应契约。
    const updated = await loadAccount(id)
    if (!updated) throw new ApiError(404, '这个账户在写入之后被删除了', 'account_not_found')

    json(res, 200, { account: updated })
  },

  DELETE: async (req, res) => {
    const id = pathId(req)

    const [existing] = await db()
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, id))

    if (!existing) throw new ApiError(404, '账户不存在', 'account_not_found')

    try {
      // 转账依赖两端账户，删账户时一并删除；其余流水保留金额与分类，只解除账户引用。
      await db()
        .delete(transactions)
        .where(
          and(
            eq(transactions.kind, 'transfer'),
            or(eq(transactions.accountId, id), eq(transactions.toAccountId, id)),
          ),
        )
      await db()
        .update(transactions)
        .set({ accountId: null })
        .where(and(eq(transactions.accountId, id), ne(transactions.kind, 'transfer')))
      await db().delete(accounts).where(eq(accounts.id, id))
    } catch (err) {
      // 约束兜底：应用层预检会有竞态，数据库约束不会。
      if (isReferenceViolation(err)) throw inUseError()
      throw err
    }

    json(res, 200, { ok: true })
  },
})

function inUseError(): ApiError {
  return new ApiError(
    409,
    '这个账户还有账目在引用它，不能删除。',
    'account_in_use',
  )
}
