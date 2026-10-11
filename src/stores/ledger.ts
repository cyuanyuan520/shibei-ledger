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
   * 保证数据已加载。并发调用会合并。
   *
   * ★ `generation` 是必须的，不是防御性编程。
   *
   * 只有 `inFlight` 去重的话有两个真实的坏路径：
   *
   *   1. **登录另一个密钥后看到上一本的账户。** 登出时 `reset()` 清空了本地，
   *      但一个在途的读并没有被打断 —— 它的响应落地时仍然会执行
   *      `accounts.value = ...`。那份数据属于**上一个会话**。
   *      用户换密钥进来，在冷启动那几秒里看到的是上一本账簿的分类与账户。
   *
   *   2. **新建账户后它不出现。** 改完之后调 `refresh()`，而 `refresh()`
   *      碰上一个在途的旧读就会直接返回那个**写操作之前**发出的 promise，
   *      于是新账户要等到下一次别的请求才冒出来。
   *
   * 两者都要求「写操作或登出恰好落在一次在途读的窗口里」，窗口很窄 ——
   * 但冷启动的 Neon 让这个窄窗口变成 3 秒以上，那就不窄了。
   *
   * 每个请求记下发出时的代次，落地时对不上就丢弃：属于旧世代的响应
   * 没有任何权利写回状态。
   */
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
    // 递增代次把在途的读废掉。只清本地状态是不够的 ——
    // 上一个会话的响应仍会落地并把那份数据写回来。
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
