<script setup lang="ts">
import { computed, watch } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { useResource } from '@/composables/useResource'
import { useLedgerStore } from '@/stores/ledger'
import { queries } from '@/lib/queries'
import { analyzeDays, budgetPace } from '@/lib/statistics'
import { formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { monthPeriodLabel } from '@/lib/date'
import InkBar from '@/components/receipt/InkBar.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'

const props = defineProps<{ stats: StatsResponse }>()
const ledger = useLedgerStore()

const page = useResource(async () => {
  const month = props.stats.month
  return { month, budgets: await queries.budgets(month) }
})

const budgets = computed(() =>
  page.data.value?.month === props.stats.month ? page.data.value.budgets : null,
)
const days = computed(() => analyzeDays(props.stats.daily, 'expense', props.stats.today))
const isCurrentMonth = computed(() => props.stats.month === props.stats.today.slice(0, 7))
const overall = computed(() => budgets.value?.overall ?? null)

/** 已花金额使用统计快照，与其余统计保持一致。 */
const rows = computed(() => (budgets.value?.categories ?? []).map((budget) => {
  const spentCents = props.stats.expenseByCategory
    .find((item) => item.categoryId === budget.categoryId)?.amountCents ?? 0
  return { ...budget, spentCents, remainingCents: budget.amountCents - spentCents }
}))
const overBudget = computed(() => rows.value
  .filter((budget) => budget.remainingCents < 0)
  .sort((a, b) => a.remainingCents - b.remainingCents))
const remainingCents = computed(() => (overall.value?.amountCents ?? 0) - props.stats.totals.expenseCents)
const usage = computed(() => overall.value ? props.stats.totals.expenseCents / overall.value.amountCents : 0)
const pace = computed(() => overall.value && isCurrentMonth.value ? budgetPace(
  overall.value.amountCents, props.stats.totals.expenseCents, days.value.expenseToDateCents,
  days.value.observedDays, props.stats.daily.length,
) : null)

watch([() => props.stats.month, () => ledger.revision], () => void page.load(), { immediate: true })
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead title="预算执行" :subtitle="monthPeriodLabel(stats.month)" align="between" />
    <ReceiptRule class="mt-4" variant="perf" />

    <div v-if="page.error.value" class="pt-4">
      <p class="alert text-[0.8125rem]">预算加载失败，其他统计不受影响。</p>
      <Button variant="outline" size="sm" class="mt-3" @click="page.load()">重试预算</Button>
    </div>

    <p v-else-if="budgets === null" class="machine py-6 text-center">正在加载预算…</p>

    <template v-else>
      <div v-if="overall" class="pt-4">
        <div class="flex items-baseline justify-between gap-3 text-[0.875rem]">
          <span class="text-ink-soft">总预算已用</span>
          <span class="num text-right text-ink">
            {{ formatYuan(stats.totals.expenseCents) }} / {{ formatYuan(overall.amountCents) }}
          </span>
        </div>
        <div class="mt-2 flex items-center gap-2">
          <InkBar class="flex-1" :value="usage" :height="6" :label="`总预算已用 ${(usage * 100).toFixed(1)}%`" />
          <span class="num text-[0.75rem] text-ink-soft">{{ (usage * 100).toFixed(1) }}%</span>
        </div>
        <dl class="space-y-2 pt-3 text-[0.8125rem]">
          <div class="flex justify-between gap-3" :class="remainingCents < 0 ? 'font-medium text-ink' : 'text-ink-soft'">
            <dt>{{ remainingCents < 0 ? '已超预算' : '剩余额度' }}</dt>
            <dd class="num text-ink">{{ formatYuanWithSymbol(Math.abs(remainingCents)) }}</dd>
          </div>
          <div v-if="pace && pace.remainingDailyCents !== null" class="flex justify-between gap-3 text-ink-soft">
            <dt>剩余日均额度</dt>
            <dd class="num text-ink">{{ formatYuanWithSymbol(pace.remainingDailyCents) }}</dd>
          </div>
          <div v-if="pace && pace.estimatedMonthCents !== null" class="flex justify-between gap-3 text-ink-soft">
            <dt>日均估算月底支出</dt>
            <dd class="num text-ink">{{ formatYuanWithSymbol(pace.estimatedMonthCents) }}</dd>
          </div>
        </dl>
        <p v-if="pace && pace.estimatedMonthCents !== null" class="machine mt-3 leading-relaxed">
          {{ pace.estimatedMonthCents > overall.amountCents ? '按当前日均支出，月底可能超预算。' : '按截至今日的日均支出估算，仅供参考。' }}
        </p>
      </div>

      <p v-else class="pt-4 text-[0.8125rem] leading-relaxed text-ink-soft">
        {{ rows.length > 0 ? '未设置总预算，以下分类预算独立统计。' : '这个月尚未设置预算。设置后可对比支出、查看剩余额度和超支情况。' }}
      </p>

      <template v-if="overBudget.length > 0">
        <ReceiptRule class="mt-4" variant="solid" />
        <p class="machine pt-3">超支分类 {{ overBudget.length }} 项</p>
        <ul class="space-y-3 pt-3">
          <li v-for="budget in overBudget" :key="budget.id">
            <div class="flex items-baseline justify-between gap-3 text-[0.8125rem]">
              <span class="min-w-0 truncate text-ink">{{ budget.categoryName }}</span>
              <span class="num shrink-0 text-ink">
                {{ formatYuan(budget.spentCents) }} / {{ formatYuan(budget.amountCents) }}
              </span>
            </div>
            <p class="machine mt-1">超出 {{ formatYuanWithSymbol(-budget.remainingCents) }}</p>
          </li>
        </ul>
      </template>
      <p v-else-if="rows.length > 0" class="machine mt-3">分类预算均未超支。</p>

      <a href="/settings" class="mt-4 inline-block text-[0.75rem] text-ink underline underline-offset-4">
        {{ overall || rows.length > 0 ? '调整预算' : '设置预算' }}
      </a>
    </template>
  </ReceiptPaper>
</template>
