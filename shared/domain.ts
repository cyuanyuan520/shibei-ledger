/**
 * 领域词汇表 —— 服务端与前端的唯一来源。
 *
 * 放在 shared/ 而不是各自定义两遍：`'expense' | 'income' | 'transfer'` 这种联合
 * 类型只要有两份，迟早会有一边加上新值而另一边不知道，然后就是运行时的
 * 「未知类型」分支。用 text 列而不是 pg enum 也是同一个考虑 ——
 * 加一个值只需要改这里和一次 CHECK 约束，不需要 ALTER TYPE。
 */

export const ACCOUNT_KINDS = ['cash', 'debit', 'credit', 'ewallet', 'investment', 'other'] as const
export type AccountKind = (typeof ACCOUNT_KINDS)[number]

export const TRANSACTION_KINDS = ['expense', 'income', 'transfer'] as const
export type TransactionKind = (typeof TRANSACTION_KINDS)[number]

export const CATEGORY_KINDS = ['expense', 'income'] as const
export type CategoryKind = (typeof CATEGORY_KINDS)[number]

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number]

/** 账户类型的中文名，界面直接取用 */
export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  cash: '现金',
  debit: '储蓄卡',
  credit: '信用卡',
  ewallet: '电子钱包',
  investment: '投资账户',
  other: '其它',
}

export const TRANSACTION_KIND_LABELS: Record<TransactionKind, string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
}
