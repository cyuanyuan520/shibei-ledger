/** 前后端共用的业务类型与枚举，数据库使用 text 与 CHECK 约束。 */

export const ACCOUNT_KINDS = ['cash', 'debit', 'credit', 'ewallet', 'investment', 'other'] as const
export type AccountKind = (typeof ACCOUNT_KINDS)[number]

export const TRANSACTION_KINDS = ['expense', 'income', 'transfer'] as const
export type TransactionKind = (typeof TRANSACTION_KINDS)[number]

export const CATEGORY_KINDS = ['expense', 'income'] as const
export type CategoryKind = (typeof CATEGORY_KINDS)[number]

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number]

export const AI_PROTOCOLS = ['openai-compatible', 'openai', 'anthropic'] as const
export type AiProtocol = (typeof AI_PROTOCOLS)[number]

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

export const AI_PROTOCOL_LABELS: Record<AiProtocol, string> = {
  'openai-compatible': 'OpenAI 兼容',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
}
