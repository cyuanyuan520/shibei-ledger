/** 联表读取流水及分类、父分类、账户信息，供列表与写入后回读复用。 */
import { and, asc, desc, eq, gt, gte, lte, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { accounts, categories, transactions } from '../../db/schema.ts'
import type { AccountDto, CategoryDto, TransactionDto } from '../../shared/contracts.ts'
import type { AccountKind, TransactionKind } from '../../shared/domain.ts'
// Neon 客户端使用别名，避免与 Drizzle SQL 模板重名。
import { db, sql as neonSql } from './db.ts'
import { toCents } from './money.ts'

const parentCategory = alias(categories, 'parent_category')
const toAccount = alias(accounts, 'to_account')

/** 查询投影同时定义返回字段与行类型，保持 DTO 映射的类型检查。 */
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
      /** 窗口函数在 LIMIT 前计算完整匹配集的总数，无需额外查询。 */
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
    // 一级分类筛选包含其子分类。
    const id = filter.categoryId
    conditions.push(
      sql`(${transactions.categoryId} = ${id}
           or ${transactions.categoryId} in (select id from categories where parent_id = ${id}))`,
    )
  }

  if (filter.accountId) {
    // 账户筛选同时匹配转入与转出方向。
    const id = filter.accountId
    conditions.push(
      sql`(${transactions.accountId} = ${id} or ${transactions.toAccountId} = ${id})`,
    )
  }

  return conditions
}

/** 返回已加载流水与区间总数，便于显示未加载提示。 */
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

/** UUID 游标分页，不因新增/删除导致 offset 位移而跳过记录。 */
export async function loadOfflinePage(after?: string) {
  const rows = await baseQuery().where(after ? gt(transactions.id, after) : undefined)
    .orderBy(asc(transactions.id)).limit(1001)
  const items = rows.slice(0, 1000).map(toDto)
  return { items, next: rows.length > 1000 ? items.at(-1)!.id : null }
}

/** 供描述性报错使用：把 kind 报成中文 */
export const KIND_LABELS: Record<TransactionKind, string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
}

// 写操作回读完整资源，复用列表的 DTO 形状。

export interface RawAccountRow {
  id: string
  name: string
  kind: string
  icon: string
  initial_balance_cents: string | number
  balance_adjustment_cents: string | number
  balance_cents: string | number | null
  include_in_net_worth: boolean
  sort_order: number
  txn_count: string | number
}

export function accountDtoFrom(row: RawAccountRow): AccountDto {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as AccountKind,
    icon: String(row.icon),
    initialBalanceCents: toCents(row.initial_balance_cents),
    balanceAdjustmentCents: toCents(row.balance_adjustment_cents),
    balanceCents: toCents(row.balance_cents),
    includeInNetWorth: Boolean(row.include_in_net_worth),
    sortOrder: Number(row.sort_order),
    transactionCount: Number(row.txn_count),
  }
}

/** 回读单个账户，余额计算与账户列表一致。 */
export async function loadAccount(id: string): Promise<AccountDto | null> {
  const rows = (await neonSql()`
    select
      a.id,
      a.name,
      a.kind,
      a.icon,
      a.initial_balance_cents,
      a.balance_adjustment_cents,
      a.include_in_net_worth,
      a.sort_order,
      a.initial_balance_cents + a.balance_adjustment_cents + coalesce(sum(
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

/** 回读分类时包含归档记录，保证归档操作仍可返回资源。 */
export async function loadCategory(id: string): Promise<CategoryDto | null> {
  const rows = await db().select().from(categories).where(eq(categories.id, id)).limit(1)
  const row = rows[0]
  return row ? categoryDtoFrom(row) : null
}
