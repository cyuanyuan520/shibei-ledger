/** 修改与删除账目，不支持更改类型。 */
import { eq } from 'drizzle-orm'
import { transactions } from '../../db/schema.ts'
import { db } from '../_lib/db.ts'
import { loadTransaction } from '../_lib/queries.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { pathId, transactionUpdateSchema } from '../_lib/validators.ts'

export default route({
  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, transactionUpdateSchema)

    const [existing] = await db()
      .select({ id: transactions.id, kind: transactions.kind })
      .from(transactions)
      .where(eq(transactions.id, id))

    if (!existing) throw new ApiError(404, '找不到了，可能已经被删除', 'transaction_not_found')

    const isTransfer = existing.kind === 'transfer'
    const patch: Partial<typeof transactions.$inferInsert> = { updatedAt: new Date() }

    if (input.amountCents !== undefined) patch.amountCents = input.amountCents
    if (input.occurredOn !== undefined) patch.occurredOn = input.occurredOn
    if (input.note !== undefined) patch.note = input.note
    if (input.accountId !== undefined) patch.accountId = input.accountId ?? null
    if (isTransfer) {
      if (input.toAccountId !== undefined) {
        if (input.toAccountId == null) {
          throw new ApiError(400, '转账必须有一个转入账户', 'missing_to_account')
        }
        patch.toAccountId = input.toAccountId
      }
    } else if (input.categoryId !== undefined) {
      patch.categoryId = input.categoryId ?? null
    }

    if (patch.accountId != null && patch.toAccountId != null && patch.accountId === patch.toAccountId) {
      throw new ApiError(400, '转账的转出与转入账户必须是两个不同的账户', 'same_account')
    }

    await db().update(transactions).set(patch).where(eq(transactions.id, id))

    json(res, 200, { transaction: await loadTransaction(id) })
  },

  DELETE: async (req, res) => {
    const id = pathId(req)

    const [existing] = await db()
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.id, id))

    if (!existing) throw new ApiError(404, '找不到了，可能已经被删除', 'transaction_not_found')

    await db().delete(transactions).where(eq(transactions.id, id))
    json(res, 200, { ok: true })
  },
})
