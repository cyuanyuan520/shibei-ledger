<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { useResource } from '@/composables/useResource'
import { useLedgerStore } from '@/stores/ledger'
import { monthPeriodLabel, receiptCode, toMonthKey } from '@/lib/date'
import type { StatsSide } from '@/lib/statistics'
import { queries } from '@/lib/queries'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import ReceiptFoot from '@/components/receipt/ReceiptFoot.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import BudgetStats from '@/components/stats/BudgetStats.vue'
import CategoryStats from '@/components/stats/CategoryStats.vue'
import ComparisonStats from '@/components/stats/ComparisonStats.vue'
import DailyStats from '@/components/stats/DailyStats.vue'
import StatsOverview from '@/components/stats/StatsOverview.vue'
import TrendStats from '@/components/stats/TrendStats.vue'
import WeekdayStats from '@/components/stats/WeekdayStats.vue'
import { Button } from '@/components/ui/button'

const sides = ['expense', 'income'] as const
const month = ref(toMonthKey(new Date()))
const side = ref<StatsSide>('expense')
const trendMonths = ref(6)
const ledger = useLedgerStore()

/** 缓存键与请求参数一致，月数与月份都会影响响应。 */
const page = useResource(async () => {
  const requestedMonth = month.value
  const requestedMonths = trendMonths.value
  return {
    month: requestedMonth,
    months: requestedMonths,
    stats: await queries.stats(requestedMonth, requestedMonths),
  }
}, () => `stats:v2:${month.value}:${trendMonths.value}`)

const stats = computed<StatsResponse | null>(() =>
  page.data.value?.month === month.value ? page.data.value.stats : null,
)
/** 趋势范围变化时只重画趋势，其余小票保持不动。 */
const trendReady = computed(() => page.data.value?.months === trendMonths.value)
const code = computed(() => receiptCode(month.value))

watch([month, trendMonths], () => void page.load(), { immediate: true })
watch(() => ledger.revision, () => void page.load())

function onSideKeydown(event: KeyboardEvent): void {
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
  if (!keys.includes(event.key)) return
  event.preventDefault()
  side.value = event.key === 'Home' ? 'expense' : event.key === 'End' ? 'income'
    : side.value === 'expense' ? 'income' : 'expense'
  const parent = (event.currentTarget as HTMLElement).parentElement
  parent?.querySelector<HTMLButtonElement>(`#stats-${side.value}-tab`)?.focus()
}
</script>

<template>
  <div class="px-3 pt-4 pb-6">
    <header class="mb-3 flex items-center justify-between gap-3 px-2">
      <h1 class="sr-only">统计</h1>
      <div class="flex items-center overflow-hidden rounded-md border border-ink/25" role="tablist" aria-label="收支类型">
        <template v-for="(option, index) in sides" :key="option">
          <span v-if="index === 1" class="h-5 w-px bg-ink/15" aria-hidden="true" />
          <button
            :id="`stats-${option}-tab`"
            type="button"
            role="tab"
            :aria-selected="side === option"
            aria-controls="stats-content"
            :tabindex="side === option ? 0 : -1"
            class="h-8 px-2.5 text-[0.75rem] leading-none transition-colors focus-visible:[outline-offset:-2px]"
            :class="side === option ? 'bg-ink font-medium text-paper' : 'text-ink-soft'"
            @click="side = option"
            @keydown="onSideKeydown"
          >
            {{ option === 'expense' ? '支出' : '收入' }}
          </button>
        </template>
      </div>
      <MonthSwitcher v-model="month" />
    </header>

    <div id="stats-content" role="tabpanel" :aria-labelledby="`stats-${side}-tab`" :aria-busy="page.loading.value">
      <ReceiptPaper v-if="page.error.value">
        <ReceiptHead title="统计加载失败" :subtitle="monthPeriodLabel(month)" />
        <p class="alert mt-4">{{ page.error.value }}</p>
        <Button variant="outline" class="mt-4 w-full" @click="page.load()">重试</Button>
      </ReceiptPaper>

      <ReceiptPaper v-else-if="page.initial.value || stats === null">
        <ReceiptHead title="统计" :subtitle="monthPeriodLabel(month)" :code="code" />
        <p class="machine py-8 text-center">正在加载…</p>
      </ReceiptPaper>

      <div v-else :key="month" class="space-y-6">
        <StatsOverview :stats="stats" :side="side" />
        <CategoryStats :stats="stats" :side="side" />
        <DailyStats :stats="stats" :side="side" />
        <TrendStats v-model:months="trendMonths" :stats="stats" :side="side" :ready="trendReady" />
        <ComparisonStats :stats="stats" :side="side" />
        <WeekdayStats :stats="stats" :side="side" />
        <BudgetStats :stats="stats" />
        <ReceiptPaper>
          <details class="mb-4 text-[0.75rem] text-ink-soft">
            <summary class="min-h-8 cursor-pointer">统计说明</summary>
            <ul class="space-y-2 py-2 leading-relaxed">
              <li>分类合并子分类；转账不计入收支。</li>
              <li>结余率 = 结余 ÷ 收入；无收入时不计算。</li>
              <li>日均和天数只算已过日期。</li>
              <li v-if="side === 'expense'">最低消费日不含零支出。</li>
              <li>本月与上月按相同天数比较；历史月按整月比较。</li>
            </ul>
          </details>
          <ReceiptFoot
            :code="`STATS-${code}`"
            greeting="统计结束"
            :lines="['金额单位：元']"
          />
        </ReceiptPaper>
      </div>
    </div>
  </div>
</template>
