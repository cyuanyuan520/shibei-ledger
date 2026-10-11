/**
 * /api/categories —— 两级分类树与新建。
 *
 * 只允许两层。三级分类在个人记账里几乎总是过度设计：它让选择变慢、
 * 统计变难解释，而收益极小。需要更细的时候，正确做法是加一个「分类 + 备注」，
 * 而不是再挖一层。
 */
import type { CategoriesResponse, CategoryDto, CategoryNodeDto } from '../../shared/contracts.ts'
import type { CategoryKind } from '../../shared/domain.ts'
import { and, eq, isNull } from 'drizzle-orm'
import { categories } from '../../db/schema.ts'
import { db, isUniqueViolation, sql } from '../_lib/db.ts'
import { categoryDtoFrom, loadCategory } from '../_lib/queries.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { categoryCreateSchema } from '../_lib/validators.ts'

export async function loadAllCategories(): Promise<CategoryDto[]> {
  const rows = await db()
    .select()
    .from(categories)
    .where(isNull(categories.archivedAt))
    .orderBy(categories.sortOrder, categories.createdAt)

  // 映射器在 _lib/queries.ts，与 loadCategory 放在一起：
  // 同一个形状要在列表与写操作后回读两处出现。
  return rows.map(categoryDtoFrom)
}

/**
 * 把平铺列表拼成两级树。
 *
 * 子目不是「只往上看一层」，而是**一直上溯到一级**：数据库层只有
 * 「不能自引用」这一条 CHECK，没有东西拦得住直接 SQL 写进一个三级分类。
 * 只看一层的话，孙分类会从树上静静消失 —— 而静默丢数据比报错更糟。
 * 上溯到底至少能让它出现在正确的位置上。
 */
export function buildTree(all: CategoryDto[]): { expense: CategoryNodeDto[]; income: CategoryNodeDto[] } {
  const byId = new Map(all.map((c) => [c.id, c]))

  function rootOf(category: CategoryDto): CategoryDto {
    let current = category
    // 层数上限只是防御循环引用，正常不会走到
    for (let depth = 0; depth < 8; depth += 1) {
      if (current.parentId === null) return current
      const parent = byId.get(current.parentId)
      // 父级缺失（被删或未加载）时把自己当根，同样是为了不丢
      if (!parent) return current
      current = parent
    }
    return current
  }

  const build = (kind: CategoryKind): CategoryNodeDto[] =>
    all
      .filter((c) => c.kind === kind && c.parentId === null)
      .map((root) => ({
        id: root.id,
        name: root.name,
        icon: root.icon,
        isSystem: root.isSystem,
        children: all
          .filter((c) => c.parentId !== null && c.kind === kind && rootOf(c).id === root.id)
          .map((child) => ({ id: child.id, name: child.name, isSystem: child.isSystem })),
      }))

  return { expense: build('expense'), income: build('income') }
}

export default route({
  GET: async (_req, res) => {
    const all = await loadAllCategories()
    const payload: CategoriesResponse = { tree: buildTree(all), all }
    json(res, 200, payload)
  },

  POST: async (req, res) => {
    const input = parseBody(req, categoryCreateSchema)

    let parentId: string | null = null

    if (input.parentId != null) {
      const [parent] = await db()
        .select({ id: categories.id, kind: categories.kind, parentId: categories.parentId })
        .from(categories)
        .where(and(eq(categories.id, input.parentId), isNull(categories.archivedAt)))

      if (!parent) throw new ApiError(400, '上级分类不存在', 'parent_not_found')
      if (parent.kind !== input.kind) {
        throw new ApiError(400, '子分类必须与上级同属支出或收入', 'kind_mismatch')
      }
      // 拒绝第三层：parent 自己已经是子分类
      if (parent.parentId !== null) {
        throw new ApiError(
          400,
          '分类最多两级。需要更细的区分时，请用备注，而不是再套一层。',
          'too_deep',
        )
      }
      parentId = parent.id
    }

    // 同级重名在这里给一句人话，而不是让唯一索引抛出 23505
    const duplicate = await db()
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.kind, input.kind),
          eq(categories.name, input.name),
          isNull(categories.archivedAt),
          parentId === null ? isNull(categories.parentId) : eq(categories.parentId, parentId),
        ),
      )

    if (duplicate.length > 0) {
      throw new ApiError(409, `同一层级下已经有「${input.name}」了`, 'duplicate_category')
    }

    // 与账户一致：排在最后，而不是默认 0 冒到列表最前面。
    // 调用方显式传了 sortOrder 就用它的（拖拽排序的场景）。
    //
    // 两个分支分开写而不是拼一段条件 SQL：neon 的标签模板返回的是 query，
    // 不是可嵌入的 SQL 片段，嵌套不上。
    let sortOrder = input.sortOrder
    if (sortOrder === 0) {
      const rows = (parentId === null
        ? await sql()`
            select coalesce(max(sort_order), 0) as max_sort
            from categories
            where parent_id is null and kind = ${input.kind}
          `
        : await sql()`
            select coalesce(max(sort_order), 0) as max_sort
            from categories
            where parent_id = ${parentId} and kind = ${input.kind}
          `) as unknown as Array<{ max_sort: number }>
      sortOrder = Number(rows[0]?.max_sort ?? 0) + 10
    }

    const [created] = await db()
      .insert(categories)
      .values({
        name: input.name,
        kind: input.kind,
        parentId,
        icon: input.icon ?? null,
        sortOrder,
        isSystem: false,
      })
      .returning({ id: categories.id })
      .catch((err: unknown) => {
        // 预检之后仍可能撞车（并发），唯一索引是最后一道。
        // 用数据库的错误码而不是应用层的先查后写，才能真正无竞态。
        if (isUniqueViolation(err)) {
          throw new ApiError(409, `同一层级下已经有「${input.name}」了`, 'duplicate_category')
        }
        throw err
      })

    // 与账户、流水一致：所有写操作都返回被改动的那个资源。
    // 这里曾经只返回 { id }，而前端把返回类型声明成了 { category: CategoryDto } ——
    // 类型断言是编译期的，拦不住这种「声明与实现不一致」，只在运行时表现为 undefined。
    json(res, 201, { category: created ? await loadCategory(created.id) : null })
  },
})
