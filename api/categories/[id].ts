/**
 * /api/categories/[id] —— 修改、归档与删除。
 *
 * 预置分类（isSystem）允许改名与归档，因为「我不用这项」是很正常的诉求；
 * 但**不允许删除**，因为它们是 seed 的一部分，下次 seed 会把它加回来 ——
 * 让一个删不掉的东西可以被删，是更糟的体验。归档才是正确的动作。
 */
import { and, eq, isNull } from 'drizzle-orm'
import { categories } from '../../db/schema.ts'
import { db, sql } from '../_lib/db.ts'
import { loadCategory } from '../_lib/queries.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { categoryUpdateSchema, pathId } from '../_lib/validators.ts'

/**
 * 数一个分类下有多少笔账 —— **含它的子目**。
 *
 * 只数自己是不够的：删一个一级分类时会连带删子目，而子目上可能挂着账目。
 * 只数自己的话预检会放行，然后在删子目时被外键 RESTRICT 拦下 ——
 * 那段精心写的 409 文案就成了死代码，用户拿到的是笼统的报错。
 */
async function countTransactions(categoryId: string): Promise<number> {
  const [row] = (await sql()`
    select count(*) as n
    from transactions
    where category_id = ${categoryId}
       or category_id in (select id from categories where parent_id = ${categoryId})
  `) as unknown as Array<{ n: string | number }>
  return Number(row?.n ?? 0)
}

export default route({
  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, categoryUpdateSchema)

    const [existing] = await db()
      .select({
        id: categories.id,
        name: categories.name,
        kind: categories.kind,
        parentId: categories.parentId,
        isSystem: categories.isSystem,
      })
      .from(categories)
      .where(eq(categories.id, id))

    if (!existing) throw new ApiError(404, '分类不存在', 'category_not_found')

    if (input.name !== undefined && input.name !== existing.name) {
      const duplicate = await db()
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            eq(categories.kind, existing.kind),
            eq(categories.name, input.name),
            isNull(categories.archivedAt),
            existing.parentId === null
              ? isNull(categories.parentId)
              : eq(categories.parentId, existing.parentId),
          ),
        )
      if (duplicate.some((row) => row.id !== id)) {
        throw new ApiError(409, `同一层级下已经有「${input.name}」了`, 'duplicate_category')
      }
    }

    const patch: Partial<typeof categories.$inferInsert> = {}
    if (input.name !== undefined) patch.name = input.name
    if (input.icon !== undefined) patch.icon = input.icon ?? null
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder

    if (input.archived !== undefined) {
      const archivedAt = input.archived ? new Date() : null
      patch.archivedAt = archivedAt

      // 归档一级分类时**连带它的子目**。
      //
      // 不连带的话会出现两个真相：tree 按 parentId 建树，父不在 all 里，
      // 整棵子树从界面上消失；而 all 里子目还在，于是选择器与统计各说各话，
      // 更糟的是可以往一个界面上根本看不见的分类里记账。
      if (existing.parentId === null) {
        await db()
          .update(categories)
          .set({ archivedAt })
          .where(eq(categories.parentId, id))
      }
    }

    if (Object.keys(patch).length > 0) {
      await db().update(categories).set(patch).where(eq(categories.id, id))
    }

    // 回读为 null 只在并发删除下发生（上面刚校验过存在）。它不可达 ≠ 它可以返回
    // 协议外的形状：客户端声明的类型是非空的。
    const updated = await loadCategory(id)
    if (!updated) throw new ApiError(404, '这个分类在写入之后被删除了', 'category_not_found')

    json(res, 200, { category: updated })
  },

  DELETE: async (req, res) => {
    const id = pathId(req)

    const [existing] = await db()
      .select({ id: categories.id, isSystem: categories.isSystem, name: categories.name })
      .from(categories)
      .where(eq(categories.id, id))

    if (!existing) throw new ApiError(404, '分类不存在', 'category_not_found')

    if (existing.isSystem) {
      throw new ApiError(
        409,
        `「${existing.name}」是内置分类，不能删除。不用它的话把它归档就好 —— 归档后它不再出现在选择器里，已有的账目也不受影响。`,
        'system_category',
      )
    }

    const used = await countTransactions(id)
    if (used > 0) {
      throw new ApiError(
        409,
        `这个分类下还有 ${used} 笔账目，不能删除。可以归档它，或先把那些账目改到别的分类。`,
        'category_in_use',
      )
    }

    // 子分类若无流水，随父一起删（外键 cascade 也会做，这里删得更干净）
    await db().delete(categories).where(eq(categories.parentId, id))
    await db().delete(categories).where(eq(categories.id, id))

    json(res, 200, { ok: true })
  },
})
