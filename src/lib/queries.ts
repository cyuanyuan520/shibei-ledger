/** 数据访问层，集中管理接口路径与请求参数。 */
import { api, apiFetch } from '@/lib/api'
import { localDb } from '@/lib/offline-db'
import { localQueries, onlineMutation, queueTransaction } from '@/lib/offline'
import type { AiProtocol, RecurrenceFrequency, TransactionKind } from '@shared/domain'
import type {
  AccountDto,
  AccountsResponse,
  AiChannelDto,
  AiChannelsResponse,
  AiChannelTestResponse,
  BudgetDto,
  BudgetsResponse,
  CategoriesResponse,
  CategoryDto,
  RecurringRuleDto,
  RecurringRulesResponse,
  StatsResponse,
  SummaryResponse,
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

/** 忽略 undefined，保留 null；分别表示不修改与置空。 */
function clean(input: object): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) result[key] = value
  }
  return result
}

/** 周期规则输入，界面须根据频率填写对应日期字段。 */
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

export interface AiChannelInput {
  name: string
  protocol: AiProtocol
  baseUrl: string
  apiKey: string
  model: string
  isActive?: boolean
}

export interface AiChannelTestInput {
  channelId?: string
  protocol?: AiProtocol
  baseUrl?: string
  apiKey?: string
  model?: string
  ocrText: string
}

export const queries = {
  session: () => api.get<{ authenticated: boolean }>('/api/auth/session'),

  summary: (month: string, recent = 0) =>
    localQueries.summary(month, recent).then((local) => local ?? api.get<SummaryResponse>(`/api/summary?month=${month}&recent=${recent}`)),

  stats: (month: string, months = 6) =>
    localQueries.stats(month, months).then((local) => local ?? api.get<StatsResponse>(`/api/stats?month=${month}&months=${months}`)),

  budgets: async (month: string) => {
    if (navigator.onLine) {
      try {
        const value = await api.get<BudgetsResponse>(`/api/budgets?month=${month}`)
        await localDb.resources.put({ key: `offline-budgets:${month}`, value, at: Date.now() })
        return (await localQueries.budgets(month)) ?? value
      } catch (error) {
        const local = await localQueries.budgets(month)
        if (local) return local
        throw error
      }
    }
    const local = await localQueries.budgets(month)
    return local ?? api.get<BudgetsResponse>(`/api/budgets?month=${month}`)
  },

  saveBudget: (input: BudgetInput) =>
    onlineMutation(api.post<{ budget: BudgetDto }>('/api/budgets', clean(input))),

  deleteBudget: (id: string) => api.delete<{ ok: true }>(`/api/budgets/${id}`),

  recurringRules: () => api.get<RecurringRulesResponse>('/api/recurring'),

  createRecurringRule: (input: RecurringInput) =>
    api.post<{ rule: RecurringRuleDto }>('/api/recurring', clean(input)),

  updateRecurringRule: (id: string, input: Partial<RecurringInput> & { isActive?: boolean }) =>
    api.patch<{ rule: RecurringRuleDto }>(`/api/recurring/${id}`, clean(input)),

  deleteRecurringRule: (id: string) => api.delete<{ ok: true }>(`/api/recurring/${id}`),

  /** 把该发生的周期账补出来。幂等，可以放心重复调。 */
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
    return localQueries.transactions(params).then((local) => local ?? api.get<TransactionListResponse>(`/api/transactions?${search.toString()}`))
  },

  accounts: () => localQueries.accounts().then((local) => local ?? api.get<AccountsResponse>('/api/accounts')),

  categories: () => localQueries.categories().then((local) => local ?? api.get<CategoriesResponse>('/api/categories')),

  createTransaction: (input: TransactionInput) =>
    queueTransaction('POST', input),

  updateTransaction: (id: string, input: Partial<TransactionInput>) =>
    queueTransaction('PATCH', input, id),

  deleteTransaction: async (id: string) => { await queueTransaction('DELETE', undefined, id); return { ok: true as const } },

  createAccount: (input: AccountInput) =>
    onlineMutation(api.post<{ account: AccountDto }>('/api/accounts', clean(input))),

  updateAccount: (id: string, input: Partial<AccountInput> & { archived?: boolean }) =>
    onlineMutation(api.patch<{ account: AccountDto }>(`/api/accounts/${id}`, clean(input))),

  deleteAccount: (id: string) => onlineMutation(api.delete<{ ok: true }>(`/api/accounts/${id}`)),

  createCategory: (input: CategoryInput) =>
    onlineMutation(api.post<{ category: CategoryDto }>('/api/categories', clean(input))),

  updateCategory: (id: string, input: { name?: string; icon?: string | null; archived?: boolean }) =>
    onlineMutation(api.patch<{ category: CategoryDto }>(`/api/categories/${id}`, clean(input))),

  deleteCategory: (id: string) => onlineMutation(api.delete<{ ok: true }>(`/api/categories/${id}`)),

  aiChannels: () => api.get<AiChannelsResponse>('/api/ai-channels'),

  createAiChannel: (input: AiChannelInput) =>
    api.post<{ channel: AiChannelDto }>('/api/ai-channels', clean(input)),

  updateAiChannel: (id: string, input: Partial<AiChannelInput>) =>
    api.patch<{ channel: AiChannelDto }>(`/api/ai-channels/${id}`, clean(input)),

  deleteAiChannel: (id: string) => api.delete<{ ok: true }>(`/api/ai-channels/${id}`),

  testAiChannel: (input: AiChannelTestInput) =>
    apiFetch<AiChannelTestResponse>('/api/ai-channels/test', {
      method: 'POST',
      body: JSON.stringify(clean(input)),
      signal: AbortSignal.timeout(18_000),
    }),
}
