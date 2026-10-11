/**
 * /api/budgets/:id —— 删除预算。
 *
 * 没有 PATCH：预算上唯一能改的就是金额，而「改成多少」这件事走
 * `POST /api/budgets` 更自然（它的身份是月份 + 分类，不是 id）。
 * 提供一个只能改一个字段的 PATCH 只会让人以为它还能改分类和月份，
 * 而那两件事会碰到唯一索引。
 */
import { eq } from 'drizzle-orm'
import { budgets } from '../../db/schema.ts'
import { db } from '../_lib/db.ts'
import { ApiError, json, route } from '../_lib/route.ts'
import { pathId } from '../_lib/validators.ts'

export default route({
  DELETE: async (req, res) => {
    const id = pathId(req)

    const [deleted] = await db()
      .delete(budgets)
      .where(eq(budgets.id, id))
      .returning({ id: budgets.id })

    if (!deleted) throw new ApiError(404, '这条预算已经不存在了', 'budget_not_found')

    json(res, 200, { ok: true })
  },
})
