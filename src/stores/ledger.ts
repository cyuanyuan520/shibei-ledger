/**
 * 账簿的静态数据：账户与分类。
 *
 * 这两份数据几乎每个页面都要用（记一笔要选分类和账户，流水要显示分类名，
 * 概览要显示账户余额），而且**极少变化**。所以放在 store 里只取一次，
 * 由改动了它们的地方主动刷新 —— 而不是每个页面各拉一遍。
 *
 * 会话失效时不保留陈旧数据：用户换了访问密钥之后看到上一个会话的账户列表，
 * 是最容易让人以为「数据串了」的情形。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ApiError } from '@/lib/api'
import { queries } from '@/lib/queries'
import type { AccountDto, CategoryDto, CategoryTreeDto } from '@shared/contracts'

export const useLedgerStore = defineStore('ledger', () => {
  const accounts = ref<AccountDto[]>([])
  const categories = ref<CategoryDto[]>([])
  const tree = ref<CategoryTreeDto>({ expense: [], income: [] })
  const netWorthCents = ref(0)

  const loading = ref(false)
  const error = ref<string | null>(null)
  let loaded = false

  /**
   * 写操作修订号。
   *
   * 记一笔、改账户之后，已经挂在屏幕上的概览与流水必须重新拉数据。
   * 用事件总线或让各个视图自己刷新都容易漏掉一处（而「漏掉一处」的表现是
   * 用户记完一笔却发现列表没变，然后反复点击重试）。
   * 统一成「写操作之后 touch()，视图 watch 它」——只有一条路径，不会漏。
   */
  const revision = ref(0)

  function touch(): void {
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

  /**
   * 保证数据已加载。并发调用会合并 —— 首屏概览与流水可能同时挂载，
   * 没有这一层就会打出两个一模一样的请求。
   */
  let inFlight: Promise<void> | null = null

  async function ensure(): Promise<void> {
    if (loaded) return
    if (inFlight) return inFlight

    inFlight = (async () => {
      loading.value = true
      error.value = null
      try {
        const [accountData, categoryData] = await Promise.all([
          queries.accounts(),
          queries.categories(),
        ])
        accounts.value = accountData.accounts
        netWorthCents.value = accountData.netWorthCents
        categories.value = categoryData.all
        tree.value = categoryData.tree
        loaded = true
      } catch (err) {
        error.value = err instanceof ApiError ? err.message : '账户与分类加载失败。'
      } finally {
        loading.value = false
        inFlight = null
      }
    })()

    return inFlight
  }

  /** 改动账户/分类之后调用。与 ensure 的区别是它一定会重新请求。 */
  async function refresh(): Promise<void> {
    loaded = false
    await ensure()
  }

  /** 退出登录时必须清空：换个密钥进来就是另一本账簿了 */
  function reset(): void {
    accounts.value = []
    categories.value = []
    tree.value = { expense: [], income: [] }
    netWorthCents.value = 0
    error.value = null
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
