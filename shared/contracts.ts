/**
 * 接口契约 —— 服务端返回什么，前端就按什么读。
 *
 * 两边共用同一份定义，于是「后端加了一个字段」与「前端以为它存在」
 * 之间不再有信息差。这些是纯类型，编译后全部消失，不会把服务端代码
 * 带进前端产物。
 */
import type { AccountKind, CategoryKind, TransactionKind } from './domain.ts'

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
  // 金额与转账形态
  | 'amount_invalid'
  | 'amount_overflow'
  | 'missing_to_account'
  | 'same_account'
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
