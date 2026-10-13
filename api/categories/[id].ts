/** 修改、归档与删除分类；预置分类不可删除。 */
import { and, eq, isNull } from 'drizzle-orm'
import { categories } from '../../db/schema.ts'
import { db, sql } from '../_lib/db.ts'
import { loadCategory } from '../_lib/queries.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { categoryUpdateSchema, pathId } from '../_lib/validators.ts'

/** 统计分类及其子分类的账目引用，供删除预检使用。 */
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

      // 归档一级分类时同步归档子分类，保持树与列表一致。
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

    // 并发删除时返回不存在，不返回空资源。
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
        `「${existing.name}」是内置分类，不可删除。可归档，历史账目保留。`,
        'system_category',
      )
    }

    const used = await countTransactions(id)
    if (used > 0) {
      throw new ApiError(
        409,
        `分类含 ${used} 笔账目，不可删除。请归档或先更改账目分类。`,
        'category_in_use',
      )
    }

    // 子分类若无流水，随父一起删（外键 cascade 也会做，这里删得更干净）
    await db().delete(categories).where(eq(categories.parentId, id))
    await db().delete(categories).where(eq(categories.id, id))

    json(res, 200, { ok: true })
  },
})
