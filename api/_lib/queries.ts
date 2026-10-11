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
import type { AccountDto, CategoryDto, TransactionDto } from '../../shared/contracts.ts'
import type { AccountKind, TransactionKind } from '../../shared/domain.ts'
// 注意别与 drizzle-orm 的 sql 标签模板重名：那是构造 SQL 片段的，
// 这是拿 neon 客户端的。两者用途完全不同，混起来会得到很难懂的报错。
import { db, sql as neonSql } from './db.ts'
import { toCents } from './money.ts'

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

// ─────────────────────────────────────────────────────────────────────────────
// 账户与分类的回读
// ─────────────────────────────────────────────────────────────────────────────
//
// 放在这里的原因与流水一样：同一个 DTO 形状要在「列表」「新建后回读」
// 「修改后回读」三处出现。各写一份的结果一定是三处慢慢长得不一样，
// 而客户端的类型声明只是一句断言 —— 它挡不住这种偏差，
// 偏差只在运行时表现为「某个字段是 undefined」。
//
// 这两个函数服务的是一条契约：**所有写操作都返回被改动的那个资源**。
// 曾经不是这样：POST /api/categories 只返回 { id }，
// 两个 PATCH 返回 { ok: true }，而前端把它们的返回类型声明成了
// { category: CategoryDto } / { account: AccountDto }。
// 三处不一致，且没有任何东西会拦住它 —— 于是就有了下面这一段。

export interface RawAccountRow {
  id: string
  name: string
  kind: string
  icon: string
  initial_balance_cents: string | number
  balance_cents: string | number | null
  include_in_net_worth: boolean
  sort_order: number
  archived_at: Date | string | null
  txn_count: string | number
}

export function accountDtoFrom(row: RawAccountRow): AccountDto {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as AccountKind,
    icon: String(row.icon),
    initialBalanceCents: toCents(row.initial_balance_cents),
    balanceCents: toCents(row.balance_cents),
    includeInNetWorth: Boolean(row.include_in_net_worth),
    sortOrder: Number(row.sort_order),
    archived: row.archived_at !== null,
    transactionCount: Number(row.txn_count),
  }
}

/**
 * 读回单个账户，带推导出来的余额。
 *
 * 余额的算法必须与列表完全一致 —— 所以这里复制的是同一条 SQL，
 * 只多一个 where。两处算法分叉的话，用户在设置页看到的余额
 * 会和记账时看到的不一样，而两个数字都「看起来对」。
 */
export async function loadAccount(id: string): Promise<AccountDto | null> {
  const rows = (await neonSql()`
    select
      a.id,
      a.name,
      a.kind,
      a.icon,
      a.initial_balance_cents,
      a.include_in_net_worth,
      a.sort_order,
      a.archived_at,
      a.initial_balance_cents + coalesce(sum(
        case
          when t.kind = 'income'   and t.account_id    = a.id then  t.amount_cents
          when t.kind = 'expense'  and t.account_id    = a.id then -t.amount_cents
          when t.kind = 'transfer' and t.to_account_id = a.id then  t.amount_cents
          when t.kind = 'transfer' and t.account_id    = a.id then -t.amount_cents
          else 0
        end
      ), 0) as balance_cents,
      count(t.id) as txn_count
    from accounts a
    left join transactions t on (t.account_id = a.id or t.to_account_id = a.id)
    where a.id = ${id}
    group by a.id
  `) as unknown as RawAccountRow[]

  const row = rows[0]
  return row ? accountDtoFrom(row) : null
}

type CategoryRow = typeof categories.$inferSelect

export function categoryDtoFrom(row: CategoryRow): CategoryDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    parentId: row.parentId,
    icon: row.icon,
    sortOrder: row.sortOrder,
    isSystem: row.isSystem,
    archived: row.archivedAt !== null,
  }
}

/**
 * 读回单个分类。
 *
 * 刻意**不带** archived 过滤（列表带了）：刚归档完的分类如果读不回来，
 * 这个函数就会在成功路径上返回 null，而调用方只能把它写成 404 ——
 * 于是「归档成功」对客户端表现为「这个东西不存在」。
 */
export async function loadCategory(id: string): Promise<CategoryDto | null> {
  const rows = await db().select().from(categories).where(eq(categories.id, id)).limit(1)
  const row = rows[0]
  return row ? categoryDtoFrom(row) : null
}
