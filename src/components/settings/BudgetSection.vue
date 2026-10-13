<script setup lang="ts">
/** 预算设置列表，展示额度、已用金额与编辑入口。 */
import { computed, ref, watch } from 'vue'
import { Plus } from '@lucide/vue'
import BudgetSheet from '@/components/BudgetSheet.vue'
import InkBar from '@/components/receipt/InkBar.vue'
import { Button } from '@/components/ui/button'
import { useResource } from '@/composables/useResource'
import { formatYuan } from '@/lib/money'
import { monthPeriodLabel, toMonthKey } from '@/lib/date'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'
import type { BudgetDto } from '@shared/contracts'

const ledger = useLedgerStore()
const month = ref(toMonthKey(new Date()))

const page = useResource(async () => {
  const requested = month.value
  const result = await queries.budgets(requested)
  return { month: requested, result }
})

const view = computed(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value.result : null,
)

const sheetOpen = ref(false)
const editing = ref<BudgetDto | null>(null)

watch(
  () => ledger.revision,
  () => void page.load(),
)

watch(month, () => void page.load(), { immediate: true })

function open(budget: BudgetDto | null): void {
  editing.value = budget
  sheetOpen.value = true
}

function afterChange(): void {
  void page.load()
}

/** 剩余额度为负即超支。 */
function progress(budget: BudgetDto): number {
  if (budget.amountCents <= 0) return 0
  return Math.min(1, budget.spentCents / budget.amountCents)
}

</script>

<template>
  <div>
    <div class="px-5 pt-4">
      <div class="flex items-baseline justify-between gap-3">
        <h2 class="font-mono text-[0.9375rem] font-medium text-ink">预算</h2>
        <button
          type="button"
          class="-my-2 flex min-h-6 items-center gap-1 py-2 text-[0.75rem] text-ink-soft"
          @click="open(null)"
        >
          <Plus :size="13" :stroke-width="2" aria-hidden="true" />
          添加
        </button>
      </div>
      <p class="machine mt-1">{{ monthPeriodLabel(month) }}</p>
    </div>

    <div class="px-5 pt-3">
      <div class="h-px bg-rule-soft" role="separator" aria-hidden="true" />
    </div>

    <!-- 错误态排在空态之前 -->
    <div v-if="page.error.value" class="px-5 py-4">
      <p class="alert text-[0.8125rem]">{{ page.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="page.load()">重试</Button>
    </div>

    <p v-else-if="page.initial.value" class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      正在加载预算…
    </p>

    <div v-else-if="view && (view.overall || view.categories.length > 0)" class="px-5 py-1">
      <button
        v-if="view.overall"
        type="button"
        class="block w-full py-3 text-left transition-colors active:bg-paper-sunk"
        @click="open(view.overall)"
      >
        <div class="flex items-baseline justify-between gap-3">
          <span class="text-[0.9375rem] text-ink">总预算</span>
          <span class="num text-[0.9375rem] text-ink">
            {{ formatYuan(view.overall.spentCents) }}
            <span class="text-ink-faint">/ {{ formatYuan(view.overall.amountCents) }}</span>
          </span>
        </div>
        <InkBar class="mt-2" :value="progress(view.overall)" :label="`整月预算已用 ${Math.round(progress(view.overall) * 100)}%`" />
      </button>

      <button
        v-for="budget in view.categories"
        :key="budget.id"
        type="button"
        class="block w-full py-3 text-left transition-colors active:bg-paper-sunk"
        @click="open(budget)"
      >
        <div class="flex items-baseline justify-between gap-3">
          <span class="truncate text-[0.9375rem] text-ink">{{ budget.categoryName }}</span>
          <span class="num shrink-0 text-[0.9375rem] text-ink">
            {{ formatYuan(budget.spentCents) }}
            <span class="text-ink-faint">/ {{ formatYuan(budget.amountCents) }}</span>
          </span>
        </div>
        <InkBar class="mt-2" :value="progress(budget)" :label="`${budget.categoryName} 预算已用 ${Math.round(progress(budget) * 100)}%`" />
        <p v-if="budget.remainingCents < 0" class="machine mt-1.5">
          已超出 {{ formatYuan(-budget.remainingCents) }}
        </p>
      </button>
    </div>

    <p v-else class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      {{ monthPeriodLabel(month) }}还没有设预算
    </p>

    <p class="px-5 pb-4 text-[0.75rem] leading-relaxed text-ink-faint">
      预算用于查看支出进度，超支不影响记账
    </p>

    <BudgetSheet
      v-model:open="sheetOpen"
      :month="month"
      :budget="editing"
      @saved="afterChange"
      @deleted="afterChange"
    />
  </div>
</template>
