/**
 * /api/accounts/[id] —— 修改与删除。
 *
 * 删除的语义被刻意收紧：有流水引用的账户**不能删**，只能归档。
 * 允许删除会让历史流水的 account_id 悬空（外键 restrict 会拦，但拦下来的
 * 报错对用户毫无意义），而归档既保住了历史，也让账户从日常视图里消失。
 */
import { eq } from 'drizzle-orm'
import { accounts } from '../../db/schema.ts'
import { db, isReferenceViolation } from '../_lib/db.ts'
import { loadAccount } from '../_lib/queries.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { accountUpdateSchema, pathId } from '../_lib/validators.ts'

export default route({
  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, accountUpdateSchema)

    const [existing] = await db()
      .select({ id: accounts.id, name: accounts.name })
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
    if (input.includeInNetWorth !== undefined) {
      patch.includeInNetWorth = input.includeInNetWorth
    }
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder
    if (input.archived !== undefined) patch.archivedAt = input.archived ? new Date() : null

    await db().update(accounts).set(patch).where(eq(accounts.id, id))

    // 回读整个资源而不是回一句 { ok: true }。
    // 客户端据此直接更新本地列表，而不需要为一个改名再拉一次全量列表 ——
    // 更重要的是：只有回读才能让「服务端实际存下来的是什么」成为客户端的真相。
    //
    // 回读为 null 只在并发删除下发生（上面刚校验过存在）。它不可达 ≠ 它可以返回
    // 协议外的形状：客户端声明的类型是非空的，今天恰好没人读这个返回值，
    // 明天有人读了就是一次 TypeError。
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
    '这个账户还有账目在引用它，不能删除。请改为归档 —— 归档会把它从日常视图里收起来，历史账目不受影响。',
    'account_in_use',
  )
}
