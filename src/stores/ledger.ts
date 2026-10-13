/** 共享账户与分类数据，写入后刷新，会话失效时清空。 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ApiError } from '@/lib/api'
import { queries } from '@/lib/queries'
import { clearResourceCache } from '@/lib/resource-cache'
import type { AccountDto, CategoryDto, CategoryTreeDto } from '@shared/contracts'

export const useLedgerStore = defineStore('ledger', () => {
  const accounts = ref<AccountDto[]>([])
  const categories = ref<CategoryDto[]>([])
  const tree = ref<CategoryTreeDto>({ expense: [], income: [] })
  const netWorthCents = ref(0)

  const loading = ref(false)
  const error = ref<string | null>(null)
  let loaded = false

  /** 写入后调用 touch，视图监听修订号刷新数据。 */
  const revision = ref(0)

  function touch(): void {
    clearResourceCache('budgets:')
    revision.value += 1
  }

  /** 按 id 查分类，供流水行显示「餐饮 › 午餐」 */
  const categoryById = computed(() => {
    const map = new Map<string, CategoryDto>()
    for (const category of categories.value) map.set(category.id, category)
    return map
  })

  const accountById = computed(() => {
    const map = new Map<string, AccountDto>()
    for (const account of accounts.value) map.set(account.id, account)
    return map
  })

  /** 未归档账户，按 sortOrder 排。归档的不再出现在选择器里。 */
  const activeAccounts = computed(() => accounts.value.filter((account) => !account.archived))

  /** 合并并发读取，以请求代次丢弃写入或登出前发出的旧响应。 */
  let inFlight: Promise<void> | null = null
  let generation = 0

  async function ensure(): Promise<void> {
    if (loaded) return
    if (inFlight) return inFlight

    const mine = generation

    const promise = (async () => {
      loading.value = true
      error.value = null
      try {
        const [accountData, categoryData] = await Promise.all([
          queries.accounts(),
          queries.categories(),
        ])
        if (mine !== generation) return
        accounts.value = accountData.accounts
        netWorthCents.value = accountData.netWorthCents
        categories.value = categoryData.all
        tree.value = categoryData.tree
        loaded = true
      } catch (err) {
        if (mine !== generation) return
        error.value = err instanceof ApiError ? err.message : '账户与分类加载失败。'
      } finally {
        // 只在仍是本世代时才清 —— 否则会把一个更新世代刚发起的请求标记成完成
        if (mine === generation) {
          loading.value = false
          inFlight = null
        }
      }
    })()

    inFlight = promise
    return promise
  }

  /**
   * 改动账户/分类之后调用。
   * 递增代次并丢弃在途的旧读，所以一定会真的重新请求一次。
   */
  async function refresh(): Promise<void> {
    generation += 1
    inFlight = null
    loaded = false
    await ensure()
  }

  /** 退出登录时必须清空：换个密钥进来就是另一本账簿了 */
  function reset(): void {
    // 递增代次，防止在途响应恢复已清空的数据。
    generation += 1
    inFlight = null
    accounts.value = []
    categories.value = []
    tree.value = { expense: [], income: [] }
    netWorthCents.value = 0
    error.value = null
    loading.value = false
    loaded = false
  }

  return {
    accounts,
    categories,
    tree,
    netWorthCents,
    loading,
    error,
    revision,
    categoryById,
    accountById,
    activeAccounts,
    ensure,
    refresh,
    touch,
    reset,
  }
})
