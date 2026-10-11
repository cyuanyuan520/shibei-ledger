/**
 * 接口契约 —— 服务端返回什么，前端就按什么读。
 *
 * 两边共用同一份定义，于是「后端加了一个字段」与「前端以为它存在」
 * 之间不再有信息差。这些是纯类型，编译后全部消失，不会把服务端代码
 * 带进前端产物。
 */
import type { AccountKind, CategoryKind, RecurrenceFrequency, TransactionKind } from './domain.ts'

export interface AccountDto {
  id: string
  name: string
  kind: AccountKind
  icon: string
  /** 启用账簿时该账户已有的余额 */
  initialBalanceCents: number
  /** 由流水推导的当前余额 */
  balanceCents: number
  includeInNetWorth: boolean
  sortOrder: number
  archived: boolean
  transactionCount: number
}

export interface CategoryDto {
  id: string
  name: string
  kind: CategoryKind
  /** null 表示一级分类 */
  parentId: string | null
  /** 只有一级分类带图标 */
  icon: string | null
  sortOrder: number
  /** 预置分类：可改名可归档，但界面上会标注「内置」 */
  isSystem: boolean
  archived: boolean
}

export interface CategoryTreeDto {
  expense: CategoryNodeDto[]
  income: CategoryNodeDto[]
}

export interface CategoryNodeDto {
  id: string
  name: string
  icon: string | null
  isSystem: boolean
  children: CategoryChildDto[]
}

export interface CategoryChildDto {
  id: string
  name: string
  isSystem: boolean
}

export interface TransactionDto {
  id: string
  kind: TransactionKind
  amountCents: number
  occurredOn: string
  note: string
  categoryId: string | null
  categoryName: string | null
  /** 分类的父级名，用于在详情里显示「餐饮 › 午餐」 */
  parentCategoryId: string | null
  parentCategoryName: string | null
  /** 一级分类的图标名，流水行左侧取它 */
  categoryIcon: string | null
  accountId: string | null
  accountName: string | null
  toAccountId: string | null
  toAccountName: string | null
  recurringRuleId: string | null
  /** 记录时间。同日内排序与「最近加入」展示用得上。 */
  createdAt: string
}

/** 按日分组 —— 账簿的「日结」结构 */
export interface DayGroupDto {
  date: string
  expenseCents: number
  incomeCents: number
  items: TransactionDto[]
  /**
   * 该日结是否被 limit 截断了。
   *
   * 为 true 时**不要**画日计的结算双横线 —— 那是一个不完整的全天合计，
   * 在账页上把它画成「已结清」等于让纸说谎。
   */
  partial: boolean
}

export interface MonthTotalsDto {
  expenseCents: number
  incomeCents: number
  /** 收入 − 支出 */
  balanceCents: number
  count: number
}

export interface TransactionListResponse {
  from: string
  to: string
  /** 本次返回的条数上限 */
  limit: number
  /**
   * 是否被截断了。
   *
   * 必须有这个信号：没有它，某月有 600 笔时用户会看到 500 笔，
   * 而**合计也只是这 500 笔的合计** —— 概览页显示的却是全量，
   * 两个页面数字不一样且都没有任何解释。账本类应用最不能犯的就是这个。
   */
  hasMore: boolean
  /** 该区间内的总条数（不受 limit 影响），可用于判断是否有遗漏 */
  totalCount: number
  /**
   * **本次返回窗口内**的合计，不是区间全量。
   * 区间的全量合计请用 `/api/summary`。
   */
  totals: MonthTotalsDto
  days: DayGroupDto[]
}

export interface SummaryResponse {
  month: string
  from: string
  to: string
  totals: MonthTotalsDto
  /** 日均支出（按当月已过天数算） */
  averageDailyExpenseCents: number
  /** 本月最近几笔，供概览页使用 */
  recent: TransactionDto[]
}

export interface AccountsResponse {
  accounts: AccountDto[]
  /** 计入净资产的余额合计 */
  netWorthCents: number
}

export interface CategoriesResponse {
  tree: CategoryTreeDto
  /** 平铺列表，便于前端按 id 查名字 */
  all: CategoryDto[]
}

// ---------------------------------------------------------------------------
// 统计
// ---------------------------------------------------------------------------

/** 占比的一项。`share` 是 0–1 的小数，前端画墨条与百分比都用它。 */
export interface CategoryShareDto {
  /** 一级分类的 id；无分类的流水归入 categoryId = null 那一项 */
  categoryId: string | null
  name: string
  icon: string | null
  amountCents: number
  share: number
  count: number
}

/** 月度趋势的一个点 */
export interface TrendPointDto {
  month: string
  expenseCents: number
  incomeCents: number
  balanceCents: number
}

/** 一天的收支，用于柱状趋势 */
export interface DailyPointDto {
  date: string
  expenseCents: number
  incomeCents: number
}

export interface StatsResponse {
  month: string
  from: string
  to: string
  totals: MonthTotalsDto
  /**
   * 日均支出。
   *
   * ★ 必须由服务端给，且与 `/api/summary` 用**同一个分母**
   *   （当月按已过天数，过去的月份按整月天数）。
   *   两个页面各算一套的结果是：同一个 10 月、同一笔 31 元，
   *   两页相差 2.6 倍，而两边都没写口径。
   */
  averageDailyExpenseCents: number
  /**
   * 上个月的同口径合计。
   *
   * 整块可能为 null（上月一笔都没有）。前端必须区分
   *「上月是 0」与「没有上月可比较」—— 前者可以说「比上月多了 100%」，
   * 后者说这句话就是胡说。
   */
  previous: TrendPointDto | null
  expenseByCategory: CategoryShareDto[]
  incomeByCategory: CategoryShareDto[]
  /** 当月每天的收支，含没有账目的那些天（前端据此占位） */
  daily: DailyPointDto[]
  /** 以 month 结尾的最近 N 个月（含当月），按时间正序 */
  monthlyTrend: TrendPointDto[]
}

// ---------------------------------------------------------------------------
// 预算
// ---------------------------------------------------------------------------

export interface BudgetDto {
  id: string
  /** 该月 1 号 */
  periodMonth: string
  /** null 表示总预算 */
  categoryId: string | null
  categoryName: string | null
  categoryIcon: string | null
  amountCents: number
  /** 该月这项已经花掉多少（只算支出） */
  spentCents: number
  /** 剩余 = 预算 − 已花。可以为负 —— 超支就是负数，不需要另一个字段。 */
  remainingCents: number
  txnCount: number
}

export interface BudgetsResponse {
  month: string
  /** 总预算，没设则为 null */
  overall: BudgetDto | null
  categories: BudgetDto[]
}

// ---------------------------------------------------------------------------
// 周期记账
// ---------------------------------------------------------------------------

export interface RecurringRuleDto {
  id: string
  kind: TransactionKind
  amountCents: number
  categoryId: string | null
  categoryName: string | null
  categoryIcon: string | null
  accountId: string | null
  accountName: string | null
  toAccountId: string | null
  toAccountName: string | null
  note: string
  frequency: RecurrenceFrequency
  intervalCount: number
  dayOfMonth: number | null
  dayOfWeek: number | null
  startsOn: string
  endsOn: string | null
  lastGeneratedOn: string | null
  isActive: boolean
  /**
   * 下一次会生成哪一天。null 表示已经没有下一次（已停用或已过 endsOn）。
   *
   * 在服务端算而不是让前端算：日期推算的规则只有一份（api/_lib/recurring.ts），
   * 前端再实现一遍的结果一定是两边慢慢长得不一样，
   * 而表现是「列表说下月 1 号、实际生成在 2 号」这种极难排查的不一致。
   */
  nextOccurrence: string | null
  /** 已生成的账目数 */
  generatedCount: number
}

export interface RecurringRulesResponse {
  rules: RecurringRuleDto[]
}

/** POST /api/recurring/run 的结果 */
export interface RecurringRunResponse {
  /** 本轮处理了几条规则 */
  rules: number
  /** 本**轮**新生成了几笔流水 */
  created: number
  /**
   * 还有没补完的，调用方应当再发一次。
   *
   * 单次请求写入的行数是有上限的（见 api/_lib/recurring.ts 的
   * MAX_ROWS_PER_RUN），因为 Vercel 函数有执行时限，而超时的后果
   * 不是「慢一点」—— `db.batch` 是真原子的，一次超时 = 所有规则一条都不写。
   */
  pending: boolean
}

/**
 * 所有非 2xx 响应的形状。
 *
 * `code` 写成穷举联合而不是 `string`：否则前端一定会写出某个永远不成立的
 * 分支（比如把 account_in_use 拼成 accout_in_use，TypeScript 一声不响），
 * 而这类拼写错误只会在用户看不到正确提示时才被发现。
 */
export type ApiErrorCode =
  // 鉴权与请求形状
  | 'unauthorized'
  | 'invalid_key'
  | 'bad_origin'
  | 'method_not_allowed'
  | 'rate_limited'
  | 'network_error'
  | 'not_found'
  | 'invalid_id'
  | 'invalid_input'
  | 'invalid_date'
  | 'invalid_month'
  | 'invalid_range'
  // 数据冲突与引用
  | 'conflict'
  | 'in_use'
  | 'account_in_use'
  | 'category_in_use'
  | 'system_category'
  | 'duplicate_category'
  | 'too_deep'
  | 'kind_mismatch'
  // 找不到
  | 'account_not_found'
  | 'category_not_found'
  | 'transaction_not_found'
  | 'parent_not_found'
  | 'budget_not_found'
  | 'recurring_not_found'
  | 'export_too_large'
  // 金额与转账形态
  | 'amount_invalid'
  | 'amount_overflow'
  | 'missing_to_account'
  | 'same_account'
  // 周期规则
  | 'invalid_schedule'
  | 'invalid_frequency'
  // 服务端自身
  | 'insert_failed'
  | 'internal_error'
  | 'missing_env'
  | 'bad_key_hash'
  | 'weak_session_secret'

export interface ApiErrorBody {
  error: string
  code: ApiErrorCode
}
