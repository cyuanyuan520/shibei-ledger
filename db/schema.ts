/** 金额为 bigint 整数分，记账日为 date，余额由流水推导，周期账目由唯一索引防重。 */
import { sql, type SQL } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

// 业务枚举由 shared/domain 统一定义。
import {
  ACCOUNT_KINDS,
  AI_PROTOCOLS,
  CATEGORY_KINDS,
  RECURRENCE_FREQUENCIES,
  TRANSACTION_KINDS,
  type AccountKind,
  type AiProtocol,
  type CategoryKind,
  type RecurrenceFrequency,
  type TransactionKind,
} from '../shared/domain.ts'

export { ACCOUNT_KINDS, AI_PROTOCOLS, CATEGORY_KINDS, RECURRENCE_FREQUENCIES, TRANSACTION_KINDS }
export type { AccountKind, AiProtocol, CategoryKind, RecurrenceFrequency, TransactionKind }

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

/** DDL 不支持参数占位符，CHECK 列表仅使用已转义的编译期枚举常量。 */
function inList(values: readonly string[]): SQL {
  return sql.raw(values.map((value) => `'${value.replace(/'/g, "''")}'`).join(', '))
}

// 
// 账户
// 

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    kind: text('kind').notNull().$type<AccountKind>(),
    /** lucide 图标名 */
    icon: text('icon').notNull().default('Wallet'),
    /** 预置账户的稳定标识，不随用户改名变化。 */
    seedKey: text('seed_key'),
    /** 初始余额（原始余额），信用卡欠款为负数。 */
    initialBalanceCents: bigint('initial_balance_cents', { mode: 'number' }).notNull().default(0),
    /** 直接编辑当前余额时记录相对初始余额与流水的调整额，原始余额保持不变。 */
    balanceAdjustmentCents: bigint('balance_adjustment_cents', { mode: 'number' }).notNull().default(0),
    /** 是否计入净资产（例如「投资」账户的钱并未消失，但你可能不想混进日常余额） */
    includeInNetWorth: boolean('include_in_net_worth').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('accounts_name_not_blank', sql`btrim(${t.name}) <> ''`),
    check('accounts_kind_valid', sql`${t.kind} in (${inList(ACCOUNT_KINDS)})`),
    index('accounts_sort_idx').on(t.sortOrder),
    uniqueIndex('accounts_seed_key_unique')
      .on(t.seedKey)
      .where(sql`${t.seedKey} is not null`),
  ],
)

// 
// 分类（两级：一级是「科目」，二级是「子目」）
// 

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** null 表示一级分类 */
    // 自引用必须标注 AnyPgColumn：类型推导时 categories 自身还没构造完
    parentId: uuid('parent_id').references((): AnyPgColumn => categories.id, {
      // 删一个科目就带走它的子目；子目若有流水，会被 transactions 的 restrict 拦住。
      onDelete: 'cascade',
    }),
    kind: text('kind').notNull().$type<CategoryKind>(),
    name: text('name').notNull(),
    /** 预置分类的稳定标识，用于补齐缺失项，不覆盖名称与归档状态。 */
    seedKey: text('seed_key'),
    /** 只有一级分类带图标。详见 db/seed-data.ts 的说明。 */
    icon: text('icon'),
    sortOrder: integer('sort_order').notNull().default(0),
    /** 预置分类：可改名可归档，但界面上会提示「这是内置的」 */
    isSystem: boolean('is_system').notNull().default(false),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check('categories_name_not_blank', sql`btrim(${t.name}) <> ''`),
    check('categories_kind_valid', sql`${t.kind} in (${inList(CATEGORY_KINDS)})`),
    check('categories_not_own_parent', sql`${t.parentId} is null or ${t.id} <> ${t.parentId}`),
    index('categories_parent_idx').on(t.parentId, t.sortOrder),
    /** 外键引用目标须为表内 UNIQUE，确保在外键创建前生效。 */
    unique('categories_id_kind_unique').on(t.id, t.kind),
    /** 父子分类类型一致；parentId 为空时 MATCH SIMPLE 自动跳过。 */
    foreignKey({
      columns: [t.parentId, t.kind],
      foreignColumns: [t.id, t.kind],
      name: 'categories_parent_kind_fk',
    }).onDelete('cascade'),
    // 同一层级下不允许重名。拆成两个 partial unique index 是因为 SQL 里
    // NULL 互不相等，unique (kind, parent_id, name) 挡不住一级分类重复。
    uniqueIndex('categories_root_unique')
      .on(t.kind, t.name)
      .where(sql`${t.parentId} is null and ${t.archivedAt} is null`),
    uniqueIndex('categories_child_unique')
      .on(t.parentId, t.name)
      .where(sql`${t.parentId} is not null and ${t.archivedAt} is null`),
    uniqueIndex('categories_seed_key_unique')
      .on(t.seedKey)
      .where(sql`${t.seedKey} is not null`),
  ],
)

// 
// 周期记账规则
// 

export const recurringRules = pgTable(
  'recurring_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull().$type<TransactionKind>(),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'cascade' }),
    toAccountId: uuid('to_account_id').references(() => accounts.id, { onDelete: 'cascade' }),
    note: text('note').notNull().default(''),

    frequency: text('frequency').notNull().$type<RecurrenceFrequency>(),
    /** 每 N 个周期一次（intervalCount=2 且 monthly 即「隔月」） */
    intervalCount: integer('interval_count').notNull().default(1),
    /** monthly 用：几号。当月没有这一天时取当月最后一天。 */
    dayOfMonth: smallint('day_of_month'),
    /** weekly 用：0=周日 */
    dayOfWeek: smallint('day_of_week'),

    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on'),
    /** 补生成的水位线：只补到这一天为止 */
    lastGeneratedOn: date('last_generated_on'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('recurring_amount_positive', sql`${t.amountCents} > 0`),
    check('recurring_kind_valid', sql`${t.kind} in (${inList(TRANSACTION_KINDS)})`),
    check('recurring_frequency_valid', sql`${t.frequency} in (${inList(RECURRENCE_FREQUENCIES)})`),
    check('recurring_interval_positive', sql`${t.intervalCount} >= 1`),
    check('recurring_ends_after_starts', sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
    check('recurring_day_of_month_range', sql`${t.dayOfMonth} is null or ${t.dayOfMonth} between 1 and 31`),
    check('recurring_day_of_week_range', sql`${t.dayOfWeek} is null or ${t.dayOfWeek} between 0 and 6`),
    /** 每月须指定几号，每周须指定星期；每日与每年按开始日期计算。 */
    check(
      'recurring_schedule_complete',
      sql`(${t.frequency} <> 'monthly' or ${t.dayOfMonth} is not null)
          and (${t.frequency} <> 'weekly' or ${t.dayOfWeek} is not null)`,
    ),
    check(
      'recurring_transfer_shape',
      sql`(${t.kind} <> 'transfer') or (${t.categoryId} is null and ${t.toAccountId} is not null)`,
    ),
    // 周期规则须满足与流水相同的转账约束，避免生成时整批回滚。
    check(
      'recurring_transfer_needs_two_accounts',
      sql`(${t.kind} <> 'transfer') or (${t.accountId} is not null and ${t.accountId} <> ${t.toAccountId})`,
    ),
    // 与流水同理：规则的 kind 必须与它的分类一致
    foreignKey({
      columns: [t.categoryId, t.kind],
      foreignColumns: [categories.id, categories.kind],
      name: 'recurring_category_kind_fk',
    }).onDelete('cascade'),
    index('recurring_pending_idx').on(t.isActive, t.startsOn),
  ],
)

// 
// 流水
// 

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull().$type<TransactionKind>(),
    /** 恒为正数，方向由 kind 表达 */
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    /** 记账日 */
    occurredOn: date('occurred_on').notNull(),

    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    /** 转出账户；支出/收入的账户可以是 null（不是每个人都关心钱从哪出） */
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    /** 转入账户，仅转账使用 */
    toAccountId: uuid('to_account_id').references(() => accounts.id, { onDelete: 'restrict' }),
    /** 由哪条周期规则生成；null 表示手工记账 */
    recurringRuleId: uuid('recurring_rule_id').references(() => recurringRules.id, {
      // 删规则不删历史账目：已生成的流水是真实的账，规则只是个模板
      onDelete: 'set null',
    }),
    note: text('note').notNull().default(''),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('txn_amount_positive', sql`${t.amountCents} > 0`),
    check('txn_kind_valid', sql`${t.kind} in (${inList(TRANSACTION_KINDS)})`),
    check(
      'txn_transfer_shape',
      sql`(${t.kind} <> 'transfer') or (${t.categoryId} is null and ${t.toAccountId} is not null)`,
    ),
    check(
      'txn_nontransfer_shape',
      sql`(${t.kind} = 'transfer') or (${t.toAccountId} is null)`,
    ),
    check(
      'txn_transfer_needs_two_accounts',
      sql`(${t.kind} <> 'transfer') or (${t.accountId} is not null and ${t.accountId} <> ${t.toAccountId})`,
    ),

    // 索引顺序匹配流水页的日期与记录时间倒序查询。
    index('txn_occurred_idx').on(t.occurredOn.desc(), t.createdAt.desc(), t.id.desc()),
    index('txn_category_idx').on(t.categoryId, t.occurredOn),
    index('txn_account_idx').on(t.accountId, t.occurredOn),
    // 转入与转出两侧均建索引，支持余额查询的 BitmapOr。
    index('txn_to_account_idx').on(t.toAccountId, t.occurredOn),

    /** 流水与分类类型须一致；未分类或转账由 MATCH SIMPLE 跳过。 */
    foreignKey({
      columns: [t.categoryId, t.kind],
      foreignColumns: [categories.id, categories.kind],
      name: 'txn_category_kind_fk',
    }).onDelete('restrict'),

    // 同一规则在同一天最多生成一笔账目。
    uniqueIndex('txn_recurring_unique')
      .on(t.recurringRuleId, t.occurredOn)
      .where(sql`${t.recurringRuleId} is not null`),
  ],
)

// 
// 预算
// 

export const budgets = pgTable(
  'budgets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** 该月 1 号。用 date 而不是 'YYYY-MM' 文本，月份区间查询才能走索引。 */
    periodMonth: date('period_month').notNull(),
    /** null 表示总预算 */
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'cascade' }),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('budgets_amount_positive', sql`${t.amountCents} > 0`),
    check('budgets_period_is_first_day', sql`extract(day from ${t.periodMonth}) = 1`),
    uniqueIndex('budgets_overall_unique')
      .on(t.periodMonth)
      .where(sql`${t.categoryId} is null`),
    uniqueIndex('budgets_category_unique')
      .on(t.periodMonth, t.categoryId)
      .where(sql`${t.categoryId} is not null`),
  ],
)

//
// AI 渠道
//

export const aiChannels = pgTable(
  'ai_channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    protocol: text('protocol').notNull().$type<AiProtocol>(),
    baseUrl: text('base_url').notNull(),
    apiKey: text('api_key').notNull(),
    model: text('model').notNull(),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('ai_channels_name_not_blank', sql`btrim(${t.name}) <> ''`),
    check('ai_channels_protocol_valid', sql`${t.protocol} in (${inList(AI_PROTOCOLS)})`),
    check('ai_channels_base_url_not_blank', sql`btrim(${t.baseUrl}) <> ''`),
    check('ai_channels_api_key_not_blank', sql`btrim(${t.apiKey}) <> ''`),
    check('ai_channels_model_not_blank', sql`btrim(${t.model}) <> ''`),
    /** 同一时刻最多只有一个启用的 AI 渠道。 */
    uniqueIndex('ai_channels_single_active_unique')
      .on(t.isActive)
      .where(sql`${t.isActive} = true`),
  ],
)

// 
// 推导类型
// 

export type Account = typeof accounts.$inferSelect
export type NewAccount = typeof accounts.$inferInsert
export type Category = typeof categories.$inferSelect
export type NewCategory = typeof categories.$inferInsert
export type Transaction = typeof transactions.$inferSelect
export type NewTransaction = typeof transactions.$inferInsert
export type Budget = typeof budgets.$inferSelect
export type NewBudget = typeof budgets.$inferInsert
export type RecurringRule = typeof recurringRules.$inferSelect
export type NewRecurringRule = typeof recurringRules.$inferInsert
export type AiChannel = typeof aiChannels.$inferSelect
export type NewAiChannel = typeof aiChannels.$inferInsert

/** 供 drizzle() 使用，启用 db.query.* 的类型推导 */
export const schema = {
  accounts,
  categories,
  transactions,
  budgets,
  recurringRules,
  aiChannels,
}
