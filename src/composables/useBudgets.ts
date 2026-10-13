import { computed, getCurrentScope, onScopeDispose, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { BudgetDto, BudgetsResponse } from '@shared/contracts'
import { useResource } from '@/composables/useResource'
import { queries } from '@/lib/queries'
import { writeCache } from '@/lib/resource-cache'
import { useLedgerStore } from '@/stores/ledger'

export interface BudgetSnapshot {
  month: string
  result: BudgetsResponse
}

/** 概览、统计与设置共用月份缓存，先显示缓存，再读取最新预算。 */
export function useBudgets(source: MaybeRefOrGetter<string>) {
  const month = computed(() => toValue(source))
  const ledger = useLedgerStore()
  const cacheKey = () => `budgets:${month.value}`
  const page = useResource<BudgetSnapshot>(async () => {
    const requested = month.value
    return { month: requested, result: await queries.budgets(requested) }
  }, cacheKey)
  const view = computed(() => page.error.value === null && page.data.value?.month === month.value
    ? page.data.value.result : null)
  let disposed = false
  if (getCurrentScope()) onScopeDispose(() => { disposed = true })

  watch([month, () => ledger.revision], () => void page.load(), { immediate: true })

  function update(change: (result: BudgetsResponse) => BudgetsResponse): void {
    const snapshot = page.data.value
    if (disposed || !snapshot || snapshot.month !== month.value) return
    const next = { month: snapshot.month, result: change(snapshot.result) }
    page.data.value = next
    writeCache(cacheKey(), next)
  }

  /** 保存返回完整预算行，更新当前快照，不丢失同月的其他预算。 */
  function upsert(budget: BudgetDto): void {
    if (budget.periodMonth.slice(0, 7) !== month.value) return
    update((result) => budget.categoryId === null
      ? { ...result, overall: budget }
      : { ...result, categories: [
        ...result.categories.filter((item) => item.id !== budget.id && item.categoryId !== budget.categoryId),
        budget,
      ].sort((a, b) => b.amountCents - a.amountCents) })
  }

  function remove(id: string): void {
    update((result) => ({
      ...result,
      overall: result.overall?.id === id ? null : result.overall,
      categories: result.categories.filter((item) => item.id !== id),
    }))
  }

  return { ...page, view, upsert, remove }
}
