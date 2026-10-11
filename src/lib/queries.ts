/**
 * 数据访问层。
 *
 * 把「界面要什么」和「接口在哪」分开：视图里只写
 * `const { data } = useResource(() => queries.summary(month.value))`，
 * 不再出现字符串拼 query 的代码。fetch 路径集中在这里，改接口时只改一处。
 */
import { api } from '@/lib/api'
import type { RecurrenceFrequency, TransactionKind } from '@shared/domain'
import type {
  AccountDto,
  AccountsResponse,
  BudgetDto,
  BudgetsResponse,
  CategoriesResponse,
  CategoryDto,
  RecurringRuleDto,
  RecurringRulesResponse,
  RecurringRunResponse,
  StatsResponse,
  SummaryResponse,
  TransactionDto,
  TransactionListResponse,
} from '@shared/contracts'

export interface TransactionInput {
  kind: TransactionKind
  amountCents: number
  occurredOn: string
  categoryId?: string | null
  accountId?: string | null
  toAccountId?: string | null
  note?: string
}

export interface AccountInput {
  name: string
  kind: AccountDto['kind']
  icon?: string
  initialBalanceCents?: number
  includeInNetWorth?: boolean
}

export interface CategoryInput {
  name: string
  kind: CategoryDto['kind']
  parentId?: string | null
  icon?: string | null
}

/**
 * 把对象里值为 undefined 的键去掉，保留 null —— 两者语义完全不同：
 * 「不改这个字段」vs「把这个字段置空」。混为一谈的话，
 * 想让流水不再属于任何分类（传 null）会变成一次空操作，而界面已经显示成功了。
 */
function clean(input: object): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) result[key] = value
  }
  return result
}

/**
 * 周期规则的输入。
 *
 * `startsOn` 与 `frequency` 是必填的，而「几号 / 星期几」不做成可选字段的联合
 * —— 那会让「每月」这条分支在类型上也可能缺 dayOfMonth，
 * 而服务端会拒绝它。放在同一个形状里、由界面保证填对，比在类型上分叉更简单。
 */
export interface RecurringInput {
  kind: TransactionKind
  amountCents: number
  categoryId?: string | null
  accountId?: string | null
  toAccountId?: string | null
  note?: string
  frequency: RecurrenceFrequency
  intervalCount?: number
  dayOfMonth?: number | null
  dayOfWeek?: number | null
  startsOn: string
  endsOn?: string | null
}

export interface BudgetInput {
  month: string
  categoryId?: string | null
  amountCents: number
}

export const queries = {
  session: () => api.get<{ authenticated: boolean }>('/api/auth/session'),

  summary: (month: string, recent = 0) =>
    api.get<SummaryResponse>(`/api/summary?month=${month}&recent=${recent}`),

  stats: (month: string, months = 6) =>
    api.get<StatsResponse>(`/api/stats?month=${month}&months=${months}`),

  budgets: (month: string) => api.get<BudgetsResponse>(`/api/budgets?month=${month}`),

  saveBudget: (input: BudgetInput) =>
    api.post<{ budget: BudgetDto }>('/api/budgets', clean(input)),

  deleteBudget: (id: string) => api.delete<{ ok: true }>(`/api/budgets/${id}`),

  recurringRules: () => api.get<RecurringRulesResponse>('/api/recurring'),

  createRecurringRule: (input: RecurringInput) =>
    api.post<{ rule: RecurringRuleDto }>('/api/recurring', clean(input)),

  updateRecurringRule: (id: string, input: Partial<RecurringInput> & { isActive?: boolean }) =>
    api.patch<{ rule: RecurringRuleDto }>(`/api/recurring/${id}`, clean(input)),

  deleteRecurringRule: (id: string) => api.delete<{ ok: true }>(`/api/recurring/${id}`),

  /** 把该发生的周期账补出来。幂等，可以放心重复调。 */
  runRecurring: () => api.post<RecurringRunResponse>('/api/recurring/run', {}),

  transactions: (params: {
    month?: string
    from?: string
    to?: string
    categoryId?: string
    accountId?: string
    limit?: number
  }) => {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) search.set(key, String(value))
    }
    return api.get<TransactionListResponse>(`/api/transactions?${search.toString()}`)
  },

  accounts: () => api.get<AccountsResponse>('/api/accounts'),

  categories: () => api.get<CategoriesResponse>('/api/categories'),

  createTransaction: (input: TransactionInput) =>
    api.post<{ transaction: TransactionDto }>('/api/transactions', clean(input)),

  updateTransaction: (id: string, input: Partial<TransactionInput>) =>
    api.patch<{ transaction: TransactionDto }>(`/api/transactions/${id}`, clean(input)),

  deleteTransaction: (id: string) => api.delete<{ ok: true }>(`/api/transactions/${id}`),

  createAccount: (input: AccountInput) =>
    api.post<{ account: AccountDto }>('/api/accounts', clean(input)),

  updateAccount: (id: string, input: Partial<AccountInput> & { archived?: boolean }) =>
    api.patch<{ account: AccountDto }>(`/api/accounts/${id}`, clean(input)),

  deleteAccount: (id: string) => api.delete<{ ok: true }>(`/api/accounts/${id}`),

  createCategory: (input: CategoryInput) =>
    api.post<{ category: CategoryDto }>('/api/categories', clean(input)),

  updateCategory: (id: string, input: { name?: string; icon?: string | null; archived?: boolean }) =>
    api.patch<{ category: CategoryDto }>(`/api/categories/${id}`, clean(input)),

  deleteCategory: (id: string) => api.delete<{ ok: true }>(`/api/categories/${id}`),
}
