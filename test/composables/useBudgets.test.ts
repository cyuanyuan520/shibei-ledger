// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope, type MaybeRefOrGetter } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { BudgetDto, BudgetsResponse } from '@shared/contracts'
import { useBudgets, type BudgetSnapshot } from '@/composables/useBudgets'
import { staleCount } from '@/composables/useResource'
import { clearResourceCache, readCache, writeCache } from '@/lib/resource-cache'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'
import { makeBudget } from '../fixtures/stats'

vi.mock('@/lib/queries', () => ({ queries: { budgets: vi.fn() } }))
const scopes: EffectScope[] = []

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

function payload(month = '2026-03', amountCents = 10000): BudgetsResponse {
  return {
    month,
    overall: makeBudget({ periodMonth: `${month}-01`, amountCents, spentCents: 3000, remainingCents: amountCents - 3000 }),
    categories: [],
  }
}

function seed(result: BudgetsResponse): void {
  writeCache(`budgets:${result.month}`, { month: result.month, result } satisfies BudgetSnapshot)
}

function start(source: MaybeRefOrGetter<string> = '2026-03') {
  const scope = effectScope()
  scopes.push(scope)
  const resource = scope.run(() => useBudgets(source))!
  return { scope, resource }
}

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  vi.mocked(queries.budgets).mockReset()
  vi.mocked(queries.budgets).mockImplementation(async (month) => payload(month))
})

afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  localStorage.clear()
})

describe('预算月份缓存', () => {
  test('接口仍在等待时首帧已显示缓存，返回后写入新预算', async () => {
    seed(payload('2026-03', 10000))
    const pending = deferred<BudgetsResponse>()
    vi.mocked(queries.budgets).mockReturnValue(pending.promise)
    const { resource } = start()
    expect(resource.initial.value).toBe(false)
    expect(resource.loading.value).toBe(true)
    expect(resource.stale.value).toBe(true)
    expect(resource.view.value!.overall!.amountCents).toBe(10000)
    pending.resolve(payload('2026-03', 20000))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(resource.view.value!.overall!.amountCents).toBe(20000)
    expect(resource.stale.value).toBe(false)
    expect(readCache<BudgetSnapshot>('budgets:2026-03')!.result.overall!.amountCents).toBe(20000)
  })

  test('无预算也被缓存，不把已知空结果当成未加载', () => {
    seed({ month: '2026-03', overall: null, categories: [] })
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const { resource } = start()
    expect(resource.initial.value).toBe(false)
    expect(resource.view.value).toEqual({ month: '2026-03', overall: null, categories: [] })
  })

  test('没有缓存时等待接口，不伪造空预算', async () => {
    const pending = deferred<BudgetsResponse>()
    vi.mocked(queries.budgets).mockReturnValue(pending.promise)
    const { resource } = start()
    expect(resource.initial.value).toBe(true)
    expect(resource.view.value).toBeNull()
    pending.resolve(payload())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(resource.view.value!.overall!.amountCents).toBe(10000)
  })

  test('多个入口共用同一月份缓存', async () => {
    const first = start().resource
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(first.view.value!.overall!.amountCents).toBe(10000)
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const second = start().resource
    expect(second.view.value!.overall!.amountCents).toBe(10000)
    expect(second.stale.value).toBe(true)
  })

  test('切月不会将前一个月的预算放在新标题下，切回可立即使用缓存', async () => {
    seed(payload('2026-03', 10000))
    seed(payload('2026-04', 20000))
    const march = deferred<BudgetsResponse>()
    const april = deferred<BudgetsResponse>()
    vi.mocked(queries.budgets).mockImplementation((month) => month === '2026-03' ? march.promise : april.promise)
    const month = ref('2026-03')
    const { resource } = start(month)
    expect(resource.view.value!.overall!.amountCents).toBe(10000)
    month.value = '2026-04'
    expect(resource.view.value).toBeNull()
    await nextTick()
    expect(resource.view.value!.overall!.amountCents).toBe(20000)
    march.resolve(payload('2026-03', 99999))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(resource.view.value!.month).toBe('2026-04')
    expect(resource.view.value!.overall!.amountCents).toBe(20000)
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    month.value = '2026-03'
    await nextTick()
    expect(resource.view.value!.overall!.amountCents).toBe(10000)
  })

  test('记账修订清理预算缓存并刷新已用金额，不清理其他资源', async () => {
    seed(payload())
    seed(payload('2026-02'))
    writeCache('stats:v2:2026-03:6', { keep: true })
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const { resource } = start()
    useLedgerStore().touch()
    expect(readCache('budgets:2026-03')).toBeNull()
    expect(readCache('budgets:2026-02')).toBeNull()
    expect(readCache('stats:v2:2026-03:6')).toEqual({ keep: true })
    await nextTick()
    expect(queries.budgets).toHaveBeenCalledTimes(2)
    expect(resource.loading.value).toBe(true)
  })

  test('刷新失败不继续展示旧预算，重试成功恢复', async () => {
    seed(payload())
    vi.mocked(queries.budgets).mockRejectedValueOnce(new Error('offline'))
    const { resource } = start()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(resource.error.value).not.toBeNull()
    expect(resource.view.value).toBeNull()
    await resource.load()
    expect(resource.error.value).toBeNull()
    expect(resource.view.value!.overall!.amountCents).toBe(10000)
  })

  test('离开页面后不会用迟到响应恢复已清理的缓存或待更新计数', async () => {
    seed(payload())
    const before = staleCount.value
    const pending = deferred<BudgetsResponse>()
    vi.mocked(queries.budgets).mockReturnValue(pending.promise)
    const { scope, resource } = start()
    expect(staleCount.value).toBe(before + 1)
    scope.stop()
    clearResourceCache()
    pending.resolve(payload('2026-03', 20000))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(readCache('budgets:2026-03')).toBeNull()
    expect(staleCount.value).toBe(before)
    expect(resource.loading.value).toBe(false)
    await resource.load()
    expect(queries.budgets).toHaveBeenCalledTimes(1)
  })
})

describe('预算写回', () => {
  test('保存总预算立即更新当前值及缓存，保留分类预算', () => {
    const initial = payload()
    initial.categories = [makeBudget({ id: 'food', categoryId: 'food', categoryName: '餐饮' })]
    seed(initial)
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const { resource } = start()
    resource.upsert(makeBudget({ amountCents: 25000, spentCents: 3000, remainingCents: 22000 }))
    expect(resource.view.value!.overall!.amountCents).toBe(25000)
    expect(resource.view.value!.categories).toHaveLength(1)
    expect(readCache<BudgetSnapshot>('budgets:2026-03')!.result.overall!.amountCents).toBe(25000)
  })

  test('新增和编辑分类预算不重复列出，其他预算不丢失', () => {
    seed(payload())
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const { resource } = start()
    const food: BudgetDto = makeBudget({ id: 'food', categoryId: 'food', categoryName: '餐饮', amountCents: 5000 })
    resource.upsert(food)
    resource.upsert({ ...food, amountCents: 7500 })
    expect(resource.view.value!.categories).toHaveLength(1)
    expect(resource.view.value!.categories[0]!.amountCents).toBe(7500)
    expect(resource.view.value!.overall!.amountCents).toBe(10000)
  })

  test('删除总预算与分类预算立即同步缓存', () => {
    const initial = payload()
    initial.categories = [makeBudget({ id: 'food', categoryId: 'food', categoryName: '餐饮' })]
    seed(initial)
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const { resource } = start()
    resource.remove(initial.overall!.id)
    expect(resource.view.value!.overall).toBeNull()
    expect(resource.view.value!.categories).toHaveLength(1)
    resource.remove('food')
    expect(readCache<BudgetSnapshot>('budgets:2026-03')!.result).toEqual({ month: '2026-03', overall: null, categories: [] })
  })

  test('不把其他月份的预算或未知快照写成完整缓存', () => {
    vi.mocked(queries.budgets).mockReturnValue(new Promise(() => {}))
    const { resource } = start()
    resource.upsert(makeBudget({ periodMonth: '2026-02-01' }))
    resource.upsert(makeBudget())
    expect(resource.view.value).toBeNull()
    expect(readCache('budgets:2026-03')).toBeNull()
  })

  test('保存后发起校验时，之前的旧响应不得覆盖写回的数据', async () => {
    seed(payload())
    const older = deferred<BudgetsResponse>()
    const latest = deferred<BudgetsResponse>()
    vi.mocked(queries.budgets).mockReturnValueOnce(older.promise).mockReturnValueOnce(latest.promise)
    const { resource } = start()
    resource.upsert(makeBudget({ amountCents: 25000 }))
    const refresh = resource.load()
    older.resolve(payload('2026-03', 10000))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(resource.view.value!.overall!.amountCents).toBe(25000)
    expect(readCache<BudgetSnapshot>('budgets:2026-03')!.result.overall!.amountCents).toBe(25000)
    latest.resolve(payload('2026-03', 25000))
    await refresh
    expect(resource.view.value!.overall!.amountCents).toBe(25000)
  })
})
