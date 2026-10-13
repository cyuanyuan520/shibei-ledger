/** 按 ID 删除预算，金额更新由预算 POST 接口处理。 */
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
