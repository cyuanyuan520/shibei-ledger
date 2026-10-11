/**
 * 数据模型。
 *
 * 三条贯穿全表的硬约束，都由数据库而不是应用层保证：
 *
 *   1. **金额一律整数分**（bigint）。浮点数存钱是记账软件最经典的自伤：
 *      `0.1 + 0.2 !== 0.3`，到了月末汇总就会莫名少一分，而用户完全无从解释。
 *      用 bigint 而不是 integer：输入侧允许 9 位整数（约 ¥999,999,999.99），
 *      而 int4 上限 2,147,483,647 分只到 ¥21,474,836.47，差 46 倍 ——
 *      一笔大额录入就会在线上变成 500。
 *
 *   2. **日期一律 `date` 而不是 `timestamptz`**。记账日是「人所在时区的那一天」，
 *      不是某个时间点。用 timestamptz 的话，UTC+8 的晚间记账会整体错一天，
 *      月末分组的边界也会漂。
 *
 *   3. **账户余额由流水推导**，不冗余存储。任何缓存字段迟早会和流水对不上，
 *      而对不上的账本比没有账本更糟。
 *
 * 周期记账的幂等性同理交给数据库：`txn_recurring_unique` 让「同一个规则在同一天
 * 生成两笔」在物理上不可能发生，而不是靠应用层「记得先查一下」。
 */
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

// 枚举与类型定义在 shared/domain.ts —— 服务端与前端共用同一份词汇表，
// 避免两边各写一遍然后悄悄漂移。
import {
  ACCOUNT_KINDS,
  CATEGORY_KINDS,
  RECURRENCE_FREQUENCIES,
  TRANSACTION_KINDS,
  type AccountKind,
  type CategoryKind,
  type RecurrenceFrequency,
  type TransactionKind,
} from '../shared/domain.ts'

export { ACCOUNT_KINDS, CATEGORY_KINDS, RECURRENCE_FREQUENCIES, TRANSACTION_KINDS }
export type { AccountKind, CategoryKind, RecurrenceFrequency, TransactionKind }

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

/**
 * 把常量数组变成 SQL 的 IN 列表。
 *
 * 必须内联成**字面量**，不能用 `sql.join` 的参数化形式 ——
 * 那会生成 `in ($1, $2, $3)`，而 Postgres 的 DDL（CREATE TABLE / CHECK）
 * 不接受参数占位符，迁移会以一句很难看懂的解析错误失败。
 *
 * 这里不存在注入面：值全部来自 shared/domain.ts 的编译期常量，
 * 不经过任何用户输入。转义单引号只是形式上的稳妥。
 *
 * 为什么需要它：列类型是 text 而非 pg enum（加值不需要 ALTER TYPE，迁移更轻），
 * 代价就是**必须自己补 CHECK** —— 否则 `kind = 'foo'` 能写进去，
 * 而聚合里的 `case when kind='expense'` 会把它当成 0：用户会看到
 * 「本月 12 笔，合计 ¥0」这种无法解释的界面。
 */
function inList(values: readonly string[]): SQL {
  return sql.raw(values.map((value) => `'${value.replace(/'/g, "''")}'`).join(', '))
}

// ---------------------------------------------------------------------------
// 账户
// ---------------------------------------------------------------------------

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    kind: text('kind').notNull().$type<AccountKind>(),
    /** lucide 图标名 */
    icon: text('icon').notNull().default('Wallet'),
    /**
     * seed 的稳定身份，与 categories.seed_key 同理。
     * 账户名是用户领地（「储蓄卡」可以改成「工行卡」），seed 不该因此又变出一张「储蓄卡」。
     */
    seedKey: text('seed_key'),
    /**
     * 启用这本账簿时该账户已有的余额。
     * 信用卡欠款用负数表示 —— 这正是「资产」与「负债」在同一列里能共存的原因。
     */
    initialBalanceCents: bigint('initial_balance_cents', { mode: 'number' }).notNull().default(0),
    /** 是否计入净资产（例如「投资」账户的钱并未消失，但你可能不想混进日常余额） */
    includeInNetWorth: boolean('include_in_net_worth').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    /** 归档而非删除：有流水引用的账户不能消失，否则历史账目会失去上下文 */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('accounts_name_not_blank', sql`btrim(${t.name}) <> ''`),
    check('accounts_kind_valid', sql`${t.kind} in (${inList(ACCOUNT_KINDS)})`),
    index('accounts_active_idx').on(t.archivedAt, t.sortOrder),
    uniqueIndex('accounts_seed_key_unique')
      .on(t.seedKey)
      .where(sql`${t.seedKey} is not null`),
  ],
)

// ---------------------------------------------------------------------------
// 分类（两级：一级是「科目」，二级是「子目」）
// ---------------------------------------------------------------------------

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
    /**
     * seed 的稳定身份。
     *
     * 为什么不能按 name 匹配：用户把「餐饮」改名为「吃饭」后，seed 在
     * name 表里找不到「餐饮」，就会**重新创建一个「餐饮」**，而且它的 10 个子目
     * 也会按新父 id 全部重建 —— 改一个名字换来 11 行幽灵数据，用户无从解释。
     *
     * 职责划分：`seed_key` 是 seed 的唯一身份，`name` 是用户的展示字段。
     * 预置分类可以改名、可以归档，seed 只负责补齐缺失项与对齐图标/排序，
     * 绝不把用户的选择改回去。
     */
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
    /**
     * 作为复合外键的目标，让「子目与父级同属支出或收入」成为数据库事实。
     *
     * 必须用 `unique()`（表内 UNIQUE 约束）而不是 `uniqueIndex()`。
     * 后者会被 drizzle-kit 排到所有 `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY`
     * **之后**执行，而那时外键已经要求被引用列唯一了 —— 迁移会以
     * 「there is no unique constraint matching given keys」失败。
     */
    unique('categories_id_kind_unique').on(t.id, t.kind),
    /**
     * 父子 kind 必须一致。
     * MATCH SIMPLE 的语义正好是我们想要的：`parent_id is null` 时至少一列为 NULL，
     * 约束自动跳过，所以一级分类不受影响。
     */
    foreignKey({
      columns: [t.parentId, t.kind],
      foreignColumns: [t.id, t.kind],
      name: 'categories_parent_kind_fk',
    }).onDelete('cascade'),
    // 同一层级下不允许重名。拆成两个 partial unique index 是因为 SQL 里
    // NULL 互不相等，`unique (kind, parent_id, name)` 挡不住一级分类重复。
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

// ---------------------------------------------------------------------------
// 周期记账规则
// ---------------------------------------------------------------------------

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
    /**
     * 周期所需的「哪一天」必须给全。
     *
     * 缺了它，一条「每月，但没说几号」的规则可以存进库，
     * 而补生成时 `dayOfMonth ?? startsOn 的日` 会**静默地**把规则理解成
     * 「每月 startsOn 那天」—— 于是用户看到的是「我明明没选日期，它却自己定了」。
     * 宁可在写入时拒掉。
     *
     * daily 与 yearly 不需要：它们的锚点就是 startsOn 本身。
     */
    check(
      'recurring_schedule_complete',
      sql`(${t.frequency} <> 'monthly' or ${t.dayOfMonth} is not null)
          and (${t.frequency} <> 'weekly' or ${t.dayOfWeek} is not null)`,
    ),
    check(
      'recurring_transfer_shape',
      sql`(${t.kind} <> 'transfer') or (${t.categoryId} is null and ${t.toAccountId} is not null)`,
    ),
    // 这条必须与 transactions 上那条等价。少了它，一条「转账但没有转出账户」的规则
    // 能存进库，而补生成时会被流水表的约束拒掉 —— 若补生成走原子 batch，
    // 整批回滚，这条规则就永久生成不出来（毒丸）。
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

// ---------------------------------------------------------------------------
// 流水
// ---------------------------------------------------------------------------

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

    // 流水页永远按「日期倒序、同日按记录顺序倒序」读。
    // 索引把三个排序键都含进去，才能省掉那次多余的 Sort。
    index('txn_occurred_idx').on(t.occurredOn.desc(), t.createdAt.desc(), t.id.desc()),
    index('txn_category_idx').on(t.categoryId, t.occurredOn),
    index('txn_account_idx').on(t.accountId, t.occurredOn),
    // 转账的「进账侧」也需要索引：否则账户余额推导里的
    // `account_id = a.id or to_account_id = a.id` 只能用 Join Filter，
    // 退化成对整张流水表的物化重扫（BitmapOr 要求两侧都有索引）。
    index('txn_to_account_idx').on(t.toAccountId, t.occurredOn),

    /**
     * 流水的 kind 必须与它的分类一致。
     *
     * 之前这是一个真实缺口：`POST {kind:'expense', categoryId:<收入分类>}` 会 201 成功，
     * 而 Phase 4 按分类统计时会把它算进错误的口径 —— 数字看起来正常，只是错了。
     * 用复合外键而不是在 handler 里多查一次：零额外往返，且 PATCH 与直接 SQL 同样拦得住。
     * MATCH SIMPLE：`category_id is null`（含转账）自动跳过。
     */
    foreignKey({
      columns: [t.categoryId, t.kind],
      foreignColumns: [categories.id, categories.kind],
      name: 'txn_category_kind_fk',
    }).onDelete('restrict'),

    // 周期记账幂等的物理保证：同一规则同一天最多一笔。
    // 有了它，补生成逻辑即使在并发下重复执行也不会产生重复账目。
    uniqueIndex('txn_recurring_unique')
      .on(t.recurringRuleId, t.occurredOn)
      .where(sql`${t.recurringRuleId} is not null`),
  ],
)

// ---------------------------------------------------------------------------
// 预算
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// 推导类型
// ---------------------------------------------------------------------------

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

/** 供 drizzle() 使用，启用 db.query.* 的类型推导 */
export const schema = {
  accounts,
  categories,
  transactions,
  budgets,
  recurringRules,
}
