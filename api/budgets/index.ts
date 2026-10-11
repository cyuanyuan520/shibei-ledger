/**
 * /api/budgets —— 月度预算。
 *
 * ── 为什么用「增改合一」而不是 分开的 POST / PATCH ──
 *
 * 预算的天然身份是 (月份, 分类)，不是 id。用户在界面上做的事只有一件：
 * 「给 10 月的餐饮定 1500 块」—— 他已经设过一次了，现在只是想改成 1800。
 * 让他（和前端）先查一遍「这个月的餐饮有没有预算」再决定发 POST 还是 PATCH，
 * 就是把一个数据库唯一性约束泄漏成了调用方的责任：
 * 漏了那一步就会撞 23505，而用户看到的是「保存失败」。
 *
 * 所以 POST 就是 upsert。它是幂等的 —— 同样的请求发两次，结果一样。
 *
 * ── 总预算与分类预算的「已花」口径不同 ──
 *
 * 总预算的已花 = 该月全部支出，**包括没有分类的那些**。
 * 分类预算的已花 = 该分类（含子分类）的支出，未分类的自然不算。
 *
 * 于是「各项分类预算之和 < 总预算的已花」是正常的，差额就是未分类支出。
 * 这不是 bug，而是「未分类的钱确实没进任何一格」这个事实的体现。
 */
import type { BudgetDto, BudgetsResponse } from '../../shared/contracts.ts'
import { and, eq, isNull } from 'drizzle-orm'
import { budgets } from '../../db/schema.ts'
import { db, isUniqueViolation, sql } from '../_lib/db.ts'
import { toCents } from '../_lib/money.ts'
import { monthRange, monthStart, todayInAppZone } from '../_lib/period.ts'
import { ApiError, json, parseBody, parseQuery, route } from '../_lib/route.ts'
import { budgetQuerySchema, budgetUpsertSchema } from '../_lib/validators.ts'

interface RawBudgetRow {
  id: string
  period_month: string
  category_id: string | null
  amount_cents: string | number
  category_name: string | null
  category_icon: string | null
  spent_cents: string | number
  txn_count: string | number
}

/**
 * 一个月的预算，连带算好「已花」。
 *
 * 用 CTE 一次算完「按一级分类的支出」与「全月支出」，而不是发两条查询
 * 再在 JS 里对齐 —— 两条查询之间会有一个窗口，落在这个窗口里的新流水
 * 会让「已花」和「总支出」对不上，而两个数字都在同一屏上。
 */
async function queryBudgets(month: string, onlyId?: string): Promise<BudgetDto[]> {
  const { from, to } = monthRange(month)
  const periodMonth = monthStart(month)

  const rows = (await sql()`
    with spent as (
      select
        coalesce(c.parent_id, c.id) as root_id,
        sum(t.amount_cents) as amount_cents,
        count(*) as txn_count
      from transactions t
      join categories c on c.id = t.category_id
      where t.kind = 'expense' and t.occurred_on >= ${from} and t.occurred_on <= ${to}
      group by 1
    ),
    total as (
      select
        coalesce(sum(amount_cents), 0) as amount_cents,
        count(*) as txn_count
      from transactions
      where kind = 'expense' and occurred_on >= ${from} and occurred_on <= ${to}
    )
    select
      b.id,
      b.period_month::text as period_month,
      b.category_id,
      b.amount_cents,
      c.name as category_name,
      c.icon as category_icon,
      case when b.category_id is null then total.amount_cents
           else coalesce(spent.amount_cents, 0) end as spent_cents,
      case when b.category_id is null then total.txn_count
           else coalesce(spent.txn_count, 0) end as txn_count
    from budgets b
    cross join total
    left join categories c on c.id = b.category_id
    -- 子分类的支出归到它的一级分类上，与统计接口口径一致：
    -- 给「餐饮」定了预算，记在「午餐」下的钱当然算数。
    left join spent on spent.root_id = b.category_id
    where b.period_month = ${periodMonth}
      and (${onlyId ?? null}::uuid is null or b.id = ${onlyId ?? null}::uuid)
    order by b.amount_cents desc
  `) as unknown as RawBudgetRow[]

  return rows.map(toBudgetDto)
}

export function toBudgetDto(row: RawBudgetRow): BudgetDto {
  const amountCents = toCents(row.amount_cents)
  const spentCents = toCents(row.spent_cents)

  return {
    id: row.id,
    periodMonth: row.period_month,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryIcon: row.category_icon,
    amountCents,
    spentCents,
    // 超支就是负数。不另设 overBudgetCents 之类的字段 ——
    // 多一个字段就多一个可能与 remaining 不一致的地方。
    remainingCents: amountCents - spentCents,
    txnCount: Number(row.txn_count),
  }
}

export async function loadBudget(id: string, month: string): Promise<BudgetDto | null> {
  const rows = await queryBudgets(month, id)
  return rows[0] ?? null
}

export default route({
  GET: async (req, res) => {
    const query = parseQuery(req, budgetQuerySchema)
    const today = todayInAppZone()
    const month = query.month ?? today.slice(0, 7)

    const all = await queryBudgets(month)

    const payload: BudgetsResponse = {
      month,
      overall: all.find((item) => item.categoryId === null) ?? null,
      categories: all.filter((item) => item.categoryId !== null),
    }

    json(res, 200, payload)
  },

  POST: async (req, res) => {
    const input = parseBody(req, budgetUpsertSchema)
    const categoryId = input.categoryId ?? null
    const periodMonth = monthStart(input.month)

    if (categoryId !== null) await assertExpenseCategory(categoryId)

    const existing = await findExisting(periodMonth, categoryId)
    let id: string

    if (existing !== null) {
      id = existing
      await db()
        .update(budgets)
        .set({ amountCents: input.amountCents, updatedAt: new Date() })
        .where(eq(budgets.id, id))
    } else {
      const [created] = await db()
        .insert(budgets)
        .values({ periodMonth, categoryId, amountCents: input.amountCents })
        .returning({ id: budgets.id })
        .catch((err: unknown) => {
          // 并发下另一个请求刚好插了同一条。唯一索引是最后一道防线。
          if (isUniqueViolation(err)) return [] as Array<{ id: string }>
          throw err
        })

      if (created) {
        id = created.id
      } else {
        // 对方赢了，那就把值改成我们这次的 —— 语义上等价于 upsert
        const raced = await findExisting(periodMonth, categoryId)
        if (raced === null) throw new ApiError(500, '预算保存失败，请重试', 'insert_failed')
        id = raced
        await db()
          .update(budgets)
          .set({ amountCents: input.amountCents, updatedAt: new Date() })
          .where(eq(budgets.id, id))
      }
    }

    // 与其它写接口一致：返回被改动的那个资源（含算好的「已花」）
    json(res, 200, { budget: await loadBudget(id, input.month) })
  },
})

async function assertExpenseCategory(categoryId: string): Promise<void> {
  const [row] = (await sql()`
    select kind, parent_id from categories where id = ${categoryId}
  `) as unknown as Array<{ kind: string; parent_id: string | null }>

  if (!row) throw new ApiError(400, '分类不存在', 'category_not_found')
  if (row.kind !== 'expense') {
    throw new ApiError(400, '只能给支出分类设预算', 'kind_mismatch')
  }

  /*
   * ★ 只允许一级分类。
   *
   * 「已花」是按 `coalesce(parent_id, c.id)` 聚合到一级的（与统计口径一致），
   * 所以用子分类的 id 去关联永远不命中 —— 子分类预算的 spentCents 恒为 0，
   * 进度条恒为空、永不提示超支。
   *
   * 而这是**静默**的：界面会如实渲染那个 0%，看起来就像「这个月不花钱」。
   * 同一个子分类的支出在父预算里算、在它自己的预算里不算，两行还并排显示。
   *
   * 界面上没有这个入口（BudgetSheet 只列一级分类），但 API 能到达，
   * 而一个能被写入、又只能渲染错误结果的状态不该存在。
   */
  if (row.parent_id !== null) {
    throw new ApiError(
      400,
      '预算只能设在一级分类上。「餐饮」的预算已经把「午餐」的支出算在内了。',
      'invalid_category_level',
    )
  }
}

/** 找出该 (月份, 分类) 上已有的预算。categoryId 为 null 时查总预算。 */
async function findExisting(periodMonth: string, categoryId: string | null): Promise<string | null> {
  const [row] = await db()
    .select({ id: budgets.id })
    .from(budgets)
    .where(
      and(
        eq(budgets.periodMonth, periodMonth),
        categoryId === null ? isNull(budgets.categoryId) : eq(budgets.categoryId, categoryId),
      ),
    )
    .limit(1)

  return row?.id ?? null
}
