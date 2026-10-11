/**
 * 账簿 store（账户与分类）。
 *
 * 这里要验的是 Gate 3 加进去的那两样东西：
 *
 *   1. **代次守卫** —— 在途的旧响应不得写回状态。
 *      没有它就有两条真实的坏路径：登出后一个在途的读会把**上一个会话**的
 *      账户写回来（换个密钥进来看到上一本账簿）；写完之后 `refresh()` 会撞上
 *      写之前发出的 promise 而被吞掉（新账户要等下一次别的请求才出现）。
 *
 *   2. **错误态可重试** —— 失败之后 `ensure()` 必须真的再试一次，
 *      而不是因为 `loaded` 标志而直接返回。
 *
 * 两者都要求「写操作恰好落在一次在途读的窗口里」—— 窗口很窄，
 * 但冷启动的 Neon 让这个窗口是 3 秒以上，那就不窄了。
 */
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const accountsMock = vi.fn()
const categoriesMock = vi.fn()

vi.mock('@/lib/queries', () => ({
  queries: {
    accounts: () => accountsMock(),
    categories: () => categoriesMock(),
  },
}))

const { useLedgerStore } = await import('@/stores/ledger')

function account(id: string, name: string) {
  return {
    id,
    name,
    kind: 'cash' as const,
    icon: 'Wallet',
    initialBalanceCents: 0,
    balanceCents: 0,
    includeInNetWorth: true,
    sortOrder: 0,
    archived: false,
    transactionCount: 0,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const accountsResponse = (list: ReturnType<typeof account>[]) => ({
  accounts: list,
  netWorthCents: 0,
})

const categoriesResponse = (names: string[]) => ({
  tree: {
    expense: names.map((name, i) => ({ id: `c${i}`, name, icon: 'Wallet', isSystem: true, children: [] })),
    income: [],
  },
  all: names.map((name, i) => ({
    id: `c${i}`,
    name,
    kind: 'expense' as const,
    parentId: null,
    icon: 'Wallet',
    sortOrder: 0,
    isSystem: true,
    archived: false,
  })),
})

beforeEach(() => {
  setActivePinia(createPinia())
  accountsMock.mockReset()
  categoriesMock.mockReset()
})

describe('ledger store 的基本加载', () => {
  test('加载成功后账户、分类、树都有值', async () => {
    accountsMock.mockResolvedValue(accountsResponse([account('a1', '现金')]))
    categoriesMock.mockResolvedValue(categoriesResponse(['餐饮']))

    const ledger = useLedgerStore()
    await ledger.ensure()

    expect(ledger.accounts).toHaveLength(1)
    expect(ledger.categories).toHaveLength(1)
    expect(ledger.tree.expense[0].name).toBe('餐饮')
    expect(ledger.error).toBeNull()
  })

  test('并发 ensure 被合并成一个请求', async () => {
    accountsMock.mockResolvedValue(accountsResponse([account('a1', '现金')]))
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    await Promise.all([ledger.ensure(), ledger.ensure(), ledger.ensure()])

    expect(accountsMock).toHaveBeenCalledTimes(1)
    expect(categoriesMock).toHaveBeenCalledTimes(1)
  })

  test('已加载之后再 ensure 不重复请求', async () => {
    accountsMock.mockResolvedValue(accountsResponse([account('a1', '现金')]))
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    await ledger.ensure()
    await ledger.ensure()

    expect(accountsMock).toHaveBeenCalledTimes(1)
  })
})

describe('代次守卫：在途的旧响应不得写回', () => {
  test('reset() 之后，在途请求的结果必须被丢弃', async () => {
    // 这条就是「换了访问密钥却看到上一本账簿的账户」的那个 bug。
    const pending = deferred<ReturnType<typeof accountsResponse>>()
    accountsMock.mockReturnValue(pending.promise)
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    const inFlight = ledger.ensure()

    // 用户在请求还没回来时退出了登录
    ledger.reset()
    expect(ledger.accounts).toHaveLength(0)

    // 旧会话的响应现在才到 —— 它属于**上一个会话**，不能写进来
    pending.resolve(accountsResponse([account('old', '上一本的账户')]))
    await inFlight

    expect(ledger.accounts).toHaveLength(0)
    expect(ledger.error).toBeNull()
  })

  test('refresh() 不会被写操作之前发出的请求吞掉', async () => {
    // 第一次请求故意拖住，模拟「设置页挂载时的 ensure() 还在飞」。
    const slow = deferred<ReturnType<typeof accountsResponse>>()
    accountsMock.mockReturnValueOnce(slow.promise)
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    const first = ledger.ensure()

    // 用户在这期间新建了一个账户，于是调 refresh()
    accountsMock.mockResolvedValueOnce(accountsResponse([account('a1', '现金'), account('a2', '新账户')]))
    const second = ledger.refresh()

    // 旧的慢请求先结束 —— 它必须被丢弃
    slow.resolve(accountsResponse([account('a1', '现金')]))
    await first
    await second

    // 新账户必须出现，而不是被旧响应覆盖掉
    expect(ledger.accounts.map((a) => a.name)).toContain('新账户')
    expect(accountsMock).toHaveBeenCalledTimes(2)
  })

  test('reset() 之后 ensure() 能重新加载（不会卡在已加载状态）', async () => {
    accountsMock.mockResolvedValue(accountsResponse([account('a1', '现金')]))
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    await ledger.ensure()
    ledger.reset()

    accountsMock.mockResolvedValue(accountsResponse([account('b1', '另一本')]))
    await ledger.ensure()

    expect(ledger.accounts.map((a) => a.name)).toEqual(['另一本'])
  })
})

describe('错误态', () => {
  test('失败后写人话的 error，并且可以重试成功', async () => {
    accountsMock.mockRejectedValueOnce(new Error('network'))
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    await ledger.ensure()

    expect(ledger.error).toBe('账户与分类加载失败。')
    expect(ledger.accounts).toHaveLength(0)

    // 界面上的「重新载入」按钮调的就是 ensure()。
    // 如果 loaded 标志让它在失败之后直接返回，这个按钮就是死的。
    accountsMock.mockResolvedValueOnce(accountsResponse([account('a1', '现金')]))
    await ledger.ensure()

    expect(ledger.error).toBeNull()
    expect(ledger.accounts).toHaveLength(1)
  })

  test('失败之后 loading 归位（否则界面会永远停在「正在载入」）', async () => {
    accountsMock.mockRejectedValueOnce(new Error('network'))
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    await ledger.ensure()

    expect(ledger.loading).toBe(false)
  })

  test('reset() 清掉错误态', async () => {
    accountsMock.mockRejectedValueOnce(new Error('network'))
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    await ledger.ensure()
    expect(ledger.error).not.toBeNull()

    ledger.reset()
    expect(ledger.error).toBeNull()
    expect(ledger.loading).toBe(false)
  })
})

describe('派生状态', () => {
  test('activeAccounts 排除已归档的（归档的账户不该出现在记账选择器里）', async () => {
    accountsMock.mockResolvedValue(
      accountsResponse([
        account('a1', '现金'),
        { ...account('a2', '旧卡'), archived: true },
      ]),
    )
    categoriesMock.mockResolvedValue(categoriesResponse([]))

    const ledger = useLedgerStore()
    await ledger.ensure()

    expect(ledger.accounts).toHaveLength(2)
    expect(ledger.activeAccounts.map((a) => a.name)).toEqual(['现金'])
  })

  test('categoryById / accountById 可按 id 查', async () => {
    accountsMock.mockResolvedValue(accountsResponse([account('a1', '现金')]))
    categoriesMock.mockResolvedValue(categoriesResponse(['餐饮']))

    const ledger = useLedgerStore()
    await ledger.ensure()

    expect(ledger.accountById.get('a1')?.name).toBe('现金')
    expect(ledger.categoryById.get('c0')?.name).toBe('餐饮')
  })

  test('revision 在 touch() 之后递增（视图据此重新拉数据）', async () => {
    const ledger = useLedgerStore()
    expect(ledger.revision).toBe(0)
    ledger.touch()
    expect(ledger.revision).toBe(1)
    ledger.touch()
    expect(ledger.revision).toBe(2)
  })
})
