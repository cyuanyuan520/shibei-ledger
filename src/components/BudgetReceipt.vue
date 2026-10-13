<script setup lang="ts">
/** 预算进度按额度计算，条形封顶为 100%，超支金额单独显示。 */
import { computed } from 'vue'
import type { BudgetDto } from '@shared/contracts'
import { useBudgets } from '@/composables/useBudgets'
import { formatYuan } from '@/lib/money'
import InkBar from '@/components/receipt/InkBar.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'

const props = defineProps<{ month: string; code: string }>()
const page = useBudgets(() => props.month)
const view = page.view
const rows = computed(() => view.value?.categories ?? [])
const hasAny = computed(() => view.value !== null && (view.value.overall !== null || rows.value.length > 0))

function ratio(budget: BudgetDto): number {
  if (budget.amountCents <= 0) return 0
  return Math.min(1, budget.spentCents / budget.amountCents)
}

function percentValue(budget: BudgetDto): string {
  if (budget.amountCents <= 0) return '—'
  return `${Math.round((budget.spentCents / budget.amountCents) * 100)}%`
}
</script>

<template>
  <section
    v-if="page.error.value || (page.loading.value && view === null) || hasAny"
    aria-label="月度预算"
    :aria-busy="page.loading.value"
  >
    <div class="pt-3">
      <p class="receipt-label text-center">预算</p>
    </div>
    <div class="pt-3">
      <ReceiptRule variant="perf" />
    </div>

    <div v-if="page.error.value" class="pt-4">
      <p class="alert text-[0.8125rem]">预算加载失败，请重试。</p>
      <Button variant="outline" size="sm" class="mt-3" @click="page.load()">重试预算</Button>
    </div>
    <p v-else-if="view === null" class="machine py-4 text-center">正在加载预算…</p>
    <template v-else>
      <div v-if="view.overall" class="pt-4">
        <div class="flex items-baseline justify-between gap-3">
          <span class="text-[0.9375rem] text-ink">总预算</span>
          <span class="num text-[0.9375rem] text-ink">
            {{ formatYuan(view.overall.spentCents) }}
            <span class="text-ink-faint">/ {{ formatYuan(view.overall.amountCents) }}</span>
          </span>
        </div>
        <div class="mt-2 flex items-center gap-2">
          <InkBar
            class="flex-1"
            :height="6"
            :value="ratio(view.overall)"
            :label="`总预算已用 ${percentValue(view.overall)}`"
          />
          <span class="num w-11 shrink-0 text-right text-[0.75rem] leading-none text-ink-soft">
            {{ percentValue(view.overall) }}
          </span>
        </div>
        <p class="machine mt-1.5">
          <template v-if="view.overall.remainingCents >= 0">
            剩余 {{ formatYuan(view.overall.remainingCents) }}
          </template>
          <template v-else>已超出 {{ formatYuan(-view.overall.remainingCents) }}</template>
        </p>
      </div>

      <template v-if="rows.length > 0">
        <div v-if="view.overall" class="pt-4">
          <ReceiptRule variant="solid" />
        </div>
        <ul class="space-y-3.5 pt-4">
          <li v-for="budget in rows" :key="budget.id">
            <div class="flex items-baseline justify-between gap-3">
              <span class="truncate text-[0.875rem] text-ink">{{ budget.categoryName }}</span>
              <span class="num shrink-0 text-[0.875rem] text-ink">
                {{ formatYuan(budget.spentCents) }}
                <span class="text-ink-faint">/ {{ formatYuan(budget.amountCents) }}</span>
              </span>
            </div>
            <div class="mt-1.5 flex items-center gap-2">
              <InkBar
                class="flex-1"
                :height="4"
                :value="ratio(budget)"
                :label="`${budget.categoryName} 预算已用 ${percentValue(budget)}`"
              />
              <span class="num w-11 shrink-0 text-right text-[0.75rem] leading-none text-ink-soft">
                {{ percentValue(budget) }}
              </span>
            </div>
            <p v-if="budget.remainingCents < 0" class="machine mt-1">
              已超出 {{ formatYuan(-budget.remainingCents) }}
            </p>
          </li>
        </ul>
      </template>

      <div class="pt-4">
        <ReceiptRule variant="perf" />
      </div>
      <p class="machine pt-3 leading-relaxed">进度按预算额度计算，超支金额单独显示</p>
    </template>
  </section>
</template>
