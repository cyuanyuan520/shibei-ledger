// @vitest-environment node
import 'fake-indexeddb/auto'
import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { AccountDto, CategoryDto, TransactionDto } from '@shared/contracts'
import { api, ApiError } from '@/lib/api'
import { localDb, hasOfflineSession } from '@/lib/offline-db'
import { localQueries, offlineData, queueTransaction, syncOffline, syncError } from '@/lib/offline'
import { useSessionStore } from '@/stores/session'

vi.mock('@/lib/api', async (original) => ({ ...await original<typeof import('@/lib/api')>(),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))

const account: AccountDto = {
  id: 'account', name: '现金', kind: 'cash', icon: 'Wallet', initialBalanceCents: 10000,
  balanceAdjustmentCents: 0, balanceCents: 10000, includeInNetWorth: true, sortOrder: 0, transactionCount: 0,
}
const category: CategoryDto = { id: 'food', name: '餐饮', kind: 'expense', parentId: null,
  icon: 'Utensils', sortOrder: 0, isSystem: false, archived: false }
const input = { kind: 'expense' as const, amountCents: 2500, occurredOn: '2026-10-15', categoryId: 'food', accountId: 'account' }

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: false })
  vi.stubGlobal('window', { addEventListener: vi.fn() })
  setActivePinia(createPinia())
  vi.mocked(api.get).mockReset()
  vi.mocked(api.post).mockReset()
  vi.mocked(api.patch).mockReset()
  vi.mocked(api.delete).mockReset()
  await localDb.transaction('rw', localDb.tables, async () => {
    for (const table of localDb.tables) await table.clear()
    await localDb.accounts.put(account)
    await localDb.categories.put(category)
    await localDb.meta.bulkPut([{ key: 'session', value: 'test-session' }, { key: 'ready', value: 'ready' }])
  })
})
afterEach(() => vi.unstubAllGlobals())

function server(items: TransactionDto[] = []) {
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path === '/api/accounts') return { accounts: [account], netWorthCents: 10000 }
    if (path === '/api/categories') return { all: [category], tree: { expense: [], income: [] } }
    return { items, next: null, timeZone: 'Asia/Shanghai' }
  })
  vi.stubGlobal('navigator', { onLine: true })
}

test('断网保存后关闭数据库、重新打开，账目与队列都存在', async () => {
  const { transaction } = await queueTransaction('POST', input)
  localDb.close()
  await localDb.open()
  expect((await offlineData())!.transactions[0]!.id).toBe(transaction.id)
  expect(await localDb.outbox.count()).toBe(1)
  expect(api.post).not.toHaveBeenCalled()
  expect((await localQueries.summary('2026-10', 5))!.totals.expenseCents).toBe(2500)
  expect((await localQueries.accounts())!.netWorthCents).toBe(7500)
  expect((await localQueries.stats('2026-10', 6))!.expenseByCategory[0]!.amountCents).toBe(2500)
})

test('离线修改、删除立即反映在流水与余额中，转账不算收入支出', async () => {
  const created = (await queueTransaction('POST', input)).transaction
  await queueTransaction('PATCH', { amountCents: 500 }, created.id)
  expect((await localQueries.transactions({ month: '2026-10' }))!.totals.expenseCents).toBe(500)
  await queueTransaction('DELETE', undefined, created.id)
  expect((await localQueries.summary('2026-10', 5))!.totals.count).toBe(0)
  await localDb.accounts.put({ ...account, id: 'bank', name: '银行卡' })
  await queueTransaction('POST', { ...input, kind: 'transfer', categoryId: null, toAccountId: 'bank' })
  expect((await localQueries.summary('2026-10', 5))!.totals).toMatchObject({ expenseCents: 0, incomeCents: 0, count: 1 })
  expect((await localQueries.accounts())!.netWorthCents).toBe(20000)
})

test('本地余额计入余额调整额，原余额不被流水覆盖', async () => {
  await localDb.accounts.put({ ...account, balanceAdjustmentCents: -3000 })
  expect((await localQueries.accounts())!.accounts[0]!.balanceCents).toBe(7000)
})

test('离线预算按待同步账目重算，不展示过期金额', async () => {
  await localDb.resources.put({ key: 'offline-budgets:2026-10', at: 0, value: {
    month: '2026-10', overall: { id: 'budget', amountCents: 10000, categoryId: null }, categories: [],
  } })
  await queueTransaction('POST', input)
  expect((await localQueries.budgets('2026-10'))!.overall).toMatchObject({ spentCents: 2500, remainingCents: 7500, txnCount: 1 })
  expect(await localQueries.budgets('2026-09')).toBeNull()
})

test('恢复网络按顺序发送创建、修改、删除，重复删除的 404 也能完成', async () => {
  const created = (await queueTransaction('POST', input)).transaction
  await queueTransaction('PATCH', { amountCents: 100 }, created.id)
  await queueTransaction('DELETE', undefined, created.id)
  server()
  vi.mocked(api.post).mockResolvedValue({ transaction: created })
  vi.mocked(api.patch).mockResolvedValue({ transaction: { ...created, amountCents: 100 } })
  vi.mocked(api.delete).mockRejectedValue(new ApiError(404, '已删除'))
  await syncOffline()
  expect(await localDb.outbox.count()).toBe(0)
  expect((await offlineData())!.transactions).toHaveLength(0)
  expect(api.post).toHaveBeenCalledWith('/api/transactions', expect.objectContaining({ id: created.id }))
  expect(vi.mocked(api.post).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(api.patch).mock.invocationCallOrder[0]!)
})

test('响应丢失时保留同一个 UUID，重试成功才清队列', async () => {
  const created = (await queueTransaction('POST', input)).transaction
  server([created])
  vi.mocked(api.post).mockRejectedValueOnce(new ApiError(0, '断开连接')).mockResolvedValue({ transaction: created })
  await syncOffline()
  expect(await localDb.outbox.count()).toBe(1)
  await syncOffline()
  expect(await localDb.outbox.count()).toBe(0)
  expect(vi.mocked(api.post).mock.calls.map((call) => (call[1] as { id: string }).id)).toEqual([created.id, created.id])
  expect((await offlineData())!.transactions).toHaveLength(1)
})

test('业务校验失败保留账目和队列，不声称同步成功', async () => {
  await queueTransaction('POST', input)
  server()
  vi.mocked(api.post).mockRejectedValue(new ApiError(400, '分类已删除'))
  await syncOffline()
  expect(syncError.value).toBe('分类已删除')
  expect(await localDb.outbox.count()).toBe(1)
  expect((await offlineData())!.transactions).toHaveLength(1)
})

test('用户修正被拒绝的新账目后可继续同步，即使旧创建实际已成功也会保存修正值', async () => {
  const created = (await queueTransaction('POST', input)).transaction
  server()
  vi.mocked(api.post).mockRejectedValueOnce(new ApiError(400, '分类不可用'))
  await syncOffline()
  vi.stubGlobal('navigator', { onLine: false })
  await queueTransaction('PATCH', { amountCents: 500, categoryId: null }, created.id)
  const queue = await localDb.outbox.orderBy('sequence').toArray()
  expect(queue.map((change) => change.method)).toEqual(['POST', 'PATCH'])
  expect(queue.every((change) => change.transaction.amountCents === 500)).toBe(true)
  const corrected = { ...created, amountCents: 500, categoryId: null }
  server([corrected])
  vi.mocked(api.post).mockResolvedValue({ transaction: created })
  vi.mocked(api.patch).mockResolvedValue({ transaction: corrected })
  await syncOffline()
  expect(await localDb.outbox.count()).toBe(0)
  expect((await localQueries.summary('2026-10', 5))!.totals.expenseCents).toBe(500)
})

test('可删除被服务器拒绝的账目，不再让失败操作堵住队列', async () => {
  const created = (await queueTransaction('POST', input)).transaction
  server()
  vi.mocked(api.post).mockRejectedValue(new ApiError(400, '分类不可用'))
  await syncOffline()
  vi.stubGlobal('navigator', { onLine: false })
  await queueTransaction('DELETE', undefined, created.id)
  expect((await localDb.outbox.toArray()).map((change) => change.method)).toEqual(['DELETE'])
  server()
  vi.mocked(api.delete).mockRejectedValue(new ApiError(404, '尚未创建'))
  await syncOffline()
  expect(await localDb.outbox.count()).toBe(0)
  expect((await offlineData())!.transactions).toHaveLength(0)
})

test('下载第二页失败保留上次完整快照，下次继续重新下载', async () => {
  const row = (await queueTransaction('POST', input)).transaction
  await localDb.transactions.put(row)
  await localDb.outbox.clear()
  server()
  const normal = vi.mocked(api.get).getMockImplementation()!
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path === '/api/offline') return { items: [], next: 'cursor' }
    if (path.includes('after=')) throw new ApiError(0, '断网')
    return normal(path)
  })
  await syncOffline()
  expect((await offlineData())!.transactions[0]!.id).toBe(row.id)
})

test('快照下载期间新增的本机账目在下一轮立即发送，不被旧快照覆盖', async () => {
  server()
  const normal = vi.mocked(api.get).getMockImplementation()!
  const remote: TransactionDto[] = []
  let created: TransactionDto | undefined
  vi.mocked(api.post).mockImplementation(async () => { remote.push(created!); return { transaction: created } })
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path === '/api/offline') {
      if (!created) created = (await queueTransaction('POST', input)).transaction
      return { items: [...remote], next: null, timeZone: 'Asia/Shanghai' }
    }
    return normal(path)
  })
  await syncOffline()
  expect(await localDb.outbox.count()).toBe(0)
  expect(api.post).toHaveBeenCalledTimes(1)
  expect((await localQueries.summary('2026-10', 5))!.totals.count).toBe(1)
})

test('另一个标签页持有租约时不发送任何请求', async () => {
  await queueTransaction('POST', input)
  await localDb.meta.put({ key: 'sync-lock', value: JSON.stringify({ owner: 'other-tab', until: Date.now() + 60000 }) })
  server()
  await syncOffline()
  expect(api.post).not.toHaveBeenCalled()
  expect(api.get).not.toHaveBeenCalled()
})

test('支持浏览器锁时不受刷新页面遗留的旧 IDB 租约阻塞', async () => {
  const created = (await queueTransaction('POST', input)).transaction
  await localDb.meta.put({ key: 'sync-lock', value: JSON.stringify({ owner: 'closed-page', until: Date.now() + 60000 }) })
  server([created])
  const request = vi.fn(async (_name: string, callback: () => Promise<void>) => callback())
  vi.stubGlobal('navigator', { onLine: true, locks: { request } })
  vi.mocked(api.post).mockResolvedValue({ transaction: created })
  await syncOffline()
  expect(request).toHaveBeenCalledWith('shibei-ledger-sync', expect.any(Function))
  expect(await localDb.outbox.count()).toBe(0)
})

test('离线已登录设备能重新打开，服务器明确拒绝登录时不放行', async () => {
  const session = useSessionStore()
  vi.mocked(api.get).mockRejectedValue(new ApiError(0, '离线'))
  await session.refresh()
  expect(session.authenticated).toBe(true)
  vi.mocked(api.get).mockResolvedValue({ authenticated: false })
  await session.refresh()
  expect(session.authenticated).toBe(false)
  expect(await hasOfflineSession()).toBe(false)
})

test('未同步时阻止退出并保留本机队列', async () => {
  await queueTransaction('POST', input)
  const session = useSessionStore()
  await expect(session.logout()).rejects.toThrow('还有账目未同步')
  expect(await localDb.outbox.count()).toBe(1)
})

test('无首次快照时拒绝记账，不把未落盘的数据当作已保存', async () => {
  await localDb.meta.delete('ready')
  await expect(queueTransaction('POST', input)).rejects.toThrow('首次同步')
  expect(await localDb.outbox.count()).toBe(0)
})
