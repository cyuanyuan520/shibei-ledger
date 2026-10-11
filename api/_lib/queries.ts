/**
 * 流水的联表查询。
 *
 * 抽出来是因为同一份「把流水拼成前端能直接渲染的形状」的逻辑要被三处用到：
 * 列表（GET）、新建后回读（POST）、修改后回读（PATCH）。
 * 写三遍的结果一定是三处慢慢长得不一样。
 *
 * 需要四个 join：分类（叶子）、分类（父级，用于取图标与显示「餐饮 › 午餐」）、
 * 账户、转入账户。父级与转入账户各自需要别名，因为同表要连两次。
 */
import { and, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { accounts, categories, transactions } from '../../db/schema.ts'
import type { TransactionDto } from '../../shared/contracts.ts'
import type { TransactionKind } from '../../shared/domain.ts'
import { db } from './db.ts'

const parentCategory = alias(categories, 'parent_category')
const toAccount = alias(accounts, 'to_account')

/**
 * 投影定义。
 *
 * 它同时决定了两件事：SQL 里 select 什么，以及 DTO 的字段从哪来。
 * 类型上用 `Awaited<ReturnType<typeof baseQuery>>[number]` 从查询**推导**行类型，
 * 而不是另外写一个 interface 再用 `as unknown as` 断言过去 ——
 * 后者等于关掉了「投影 ↔ DTO」之间的类型检查：将来新增一个 DTO 字段却忘了加进
 * 投影时，它不会编译报错，只会静默变成 undefined。
 */
const listColumns = {
  id: transactions.id,
  kind: transactions.kind,
  amountCents: transactions.amountCents,
  occurredOn: transactions.occurredOn,
  note: transactions.note,
  createdAt: transactions.createdAt,
  categoryId: transactions.categoryId,
  categoryName: categories.name,
  categoryIcon: categories.icon,
  parentCategoryId: categories.parentId,
  parentCategoryName: parentCategory.name,
  parentCategoryIcon: parentCategory.icon,
  accountId: transactions.accountId,
  accountName: accounts.name,
  toAccountId: transactions.toAccountId,
  toAccountName: toAccount.name,
  recurringRuleId: transactions.recurringRuleId,
}

function baseQuery() {
  return db()
    .select({
      ...listColumns,
      /**
       * 区间内的真实总条数，与本次窗口无关。
       *
       * 用窗口函数而不是另发一条 `count(*)`：窗口函数在 LIMIT 之前算完整匹配集，
       * 所以结果正确，而两次往返变成一次 —— 冻结约束里写的是
       * 「每请求 ≤1 次 round-trip」，而 Neon 冷启动可能超过 3 秒。
       */
      totalCount: sql<number>`count(*) over ()::int`,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .leftJoin(parentCategory, eq(categories.parentId, parentCategory.id))
    .leftJoin(accounts, eq(transactions.accountId, accounts.id))
    .leftJoin(toAccount, eq(transactions.toAccountId, toAccount.id))
}

type TransactionRow = Awaited<ReturnType<typeof baseQuery>>[number]

function toDto(row: TransactionRow): TransactionDto {
  return {
    id: row.id,
    kind: row.kind as TransactionKind,
    amountCents: row.amountCents,
    occurredOn: row.occurredOn,
    note: row.note,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    parentCategoryId: row.parentCategoryId,
    parentCategoryName: row.parentCategoryName,
    // 子目自身没有图标，落在父级的图标上 —— 于是「午餐」也会显示餐饮的图案
    categoryIcon: row.parentCategoryIcon ?? row.categoryIcon,
    accountId: row.accountId,
    accountName: row.accountName,
    toAccountId: row.toAccountId,
    toAccountName: row.toAccountName,
    recurringRuleId: row.recurringRuleId,
    createdAt: row.createdAt.toISOString(),
  }
}

export interface TransactionFilter {
  from: string
  to: string
  categoryId?: string
  accountId?: string
  limit?: number
}

/** 把过滤条件翻译成 WHERE 子句 */
function conditionsFor(filter: TransactionFilter): SQL[] {
  const conditions: SQL[] = [
    gte(transactions.occurredOn, filter.from),
    lte(transactions.occurredOn, filter.to),
  ]

  if (filter.categoryId) {
    // **一级分类要连带它的子目**。
    //
    // 精确匹配叶子在这里是错的：用户点「餐饮」筛选时，账目往往都挂在
    // 「午餐」「晚餐」这些子目上，精确匹配会返回接近 0 条。
    // 在一个账本里，点分类看不到账会被直接理解为「数据丢了」。
    const id = filter.categoryId
    conditions.push(
      sql`(${transactions.categoryId} = ${id}
           or ${transactions.categoryId} in (select id from categories where parent_id = ${id}))`,
    )
  }

  if (filter.accountId) {
    // 账户视角必须同时覆盖「从它出去」与「进到它里面」两个方向，
    // 否则转账会从账上凭空消失
    const id = filter.accountId
    conditions.push(
      sql`(${transactions.accountId} = ${id} or ${transactions.toAccountId} = ${id})`,
    )
  }

  return conditions
}

/**
 * 按区间读取流水。
 *
 * 返回 `items` 与 `totalCount` 两个值：前者是**被 limit 截断后**的窗口，
 * 后者是区间内的真实总数。调用方必须把两者都交给前端 ——
 * 只给窗口的话，用户会看到一个内容不全、合计也不对的账页，而没有任何提示。
 */
export async function loadTransactions(
  filter: TransactionFilter,
): Promise<{ items: TransactionDto[]; totalCount: number }> {
  const limit = filter.limit ?? 500

  // 多取一条用于判断「还有没有更多」，返回前裁掉
  const rows = await baseQuery()
    .where(and(...conditionsFor(filter)))
    .orderBy(
      desc(transactions.occurredOn),
      desc(transactions.createdAt),
      desc(transactions.id),
    )
    .limit(limit + 1)

  const totalCount = rows[0]?.totalCount ?? 0
  const hasMore = rows.length > limit
  const items = (hasMore ? rows.slice(0, limit) : rows).map(toDto)

  return { items, totalCount }
}

export async function loadTransaction(id: string): Promise<TransactionDto | null> {
  const rows = await baseQuery().where(eq(transactions.id, id)).limit(1)
  const row = rows[0]
  return row ? toDto(row) : null
}

/** 供描述性报错使用：把 kind 报成中文 */
export const KIND_LABELS: Record<TransactionKind, string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
}
