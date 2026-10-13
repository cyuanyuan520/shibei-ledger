<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { analyzeDays, sideAmount, type StatsSide } from '@/lib/statistics'
import { formatSignedYuan, formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { monthPeriodLabel, receiptCode } from '@/lib/date'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

const props = defineProps<{ stats: StatsResponse; side: StatsSide }>()

const selectedDate = ref<string | null>(null)
const name = computed(() => props.side === 'expense' ? '支出' : '收入')
const isCurrentMonth = computed(() => props.stats.month === props.stats.today.slice(0, 7))
const activity = computed(() => analyzeDays(props.stats.daily, props.side, props.stats.today))
const dailyPeak = computed(() => Math.max(1, ...props.stats.daily.map((day) => sideAmount(day, props.side))))
const selectedDay = computed(() => {
  const date = selectedDate.value ?? activity.value.peakDay?.date
  return props.stats.daily.find((day) => day.date === date) ?? props.stats.daily[0] ?? null
})

watch(() => props.stats.month, () => { selectedDate.value = null })

function onDayKeydown(event: KeyboardEvent, index: number): void {
  const last = props.stats.daily.length - 1
  const next = event.key === 'ArrowLeft' ? Math.max(0, index - 1)
    : event.key === 'ArrowRight' ? Math.min(last, index + 1)
    : event.key === 'Home' ? 0 : event.key === 'End' ? last : null
  if (next === null) return
  event.preventDefault()
  selectedDate.value = props.stats.daily[next]!.date
  const parent = (event.currentTarget as HTMLElement).parentElement
  parent?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
}
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead :title="`每日${name}`" :subtitle="monthPeriodLabel(stats.month)" align="between" :code="`${receiptCode(stats.month)}-D`" />
    <ReceiptRule class="mt-4" variant="perf" />

    <div
      class="mt-5 flex h-20 items-end gap-px"
      role="group"
      :aria-label="`${monthPeriodLabel(stats.month)}每日${name}分布，已过日期中 ${activity.activeDays} 天有${name}。可用左右方向键选择日期。`"
    >
      <button
        v-for="(day, index) in stats.daily"
        :key="day.date"
        type="button"
        class="flex h-full min-w-0 flex-1 items-end rounded-sm focus-visible:[outline-offset:2px]"
        :aria-label="`${day.date}，支出 ${formatYuanWithSymbol(day.expenseCents)}，收入 ${formatYuanWithSymbol(day.incomeCents)}`"
        :aria-pressed="selectedDay?.date === day.date"
        aria-controls="stats-day-detail"
        :tabindex="selectedDay?.date === day.date ? 0 : -1"
        @click="selectedDate = day.date"
        @keydown="onDayKeydown($event, index)"
      >
        <span
          class="min-h-[2px] w-full"
          :class="[
            sideAmount(day, side) > 0 ? 'bg-ink' : 'bg-rule-soft',
            selectedDay?.date === day.date ? 'outline outline-1 outline-offset-2 outline-ink' : '',
          ]"
          :style="{ height: `${Math.max(2, sideAmount(day, side) / dailyPeak * 100)}%` }"
        />
      </button>
    </div>

    <div class="machine mt-2 flex justify-between gap-3">
      <span>1 日</span>
      <span>{{ stats.daily.length }} 日</span>
    </div>
    <p class="machine mt-2">点击柱形查看当天收支，柱高按最高日金额缩放。</p>

    <div v-if="selectedDay" id="stats-day-detail" class="mt-3 bg-paper-sunk px-3 py-3" aria-live="polite" aria-atomic="true">
      <div class="flex items-center justify-between gap-3">
        <label for="stats-day-select" class="text-[0.75rem] text-ink-soft">查看日期</label>
        <select
          id="stats-day-select"
          :value="selectedDay.date"
          aria-label="查看日期"
          class="num min-h-9 rounded-[4px] border border-ink/20 bg-paper px-2 text-[0.75rem] text-ink"
          @change="selectedDate = ($event.target as HTMLSelectElement).value"
        >
          <option v-for="day in stats.daily" :key="day.date" :value="day.date">{{ day.date }}</option>
        </select>
      </div>
      <dl class="space-y-2 pt-3 text-[0.8125rem]">
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">支出</dt>
          <dd class="num text-ink">{{ formatYuan(selectedDay.expenseCents) }}</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">收入</dt>
          <dd class="num text-ink">{{ formatYuan(selectedDay.incomeCents) }}</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">结余</dt>
          <dd class="num text-ink">{{ formatSignedYuan(selectedDay.incomeCents - selectedDay.expenseCents) }}</dd>
        </div>
      </dl>
      <p v-if="selectedDay.date > stats.today" class="machine mt-2">未来日期，显示已提前记录的账目。</p>
    </div>

    <ReceiptRule class="mt-4" variant="solid" />
    <dl v-if="activity.observedDays > 0" class="space-y-2 pt-3 text-[0.8125rem]">
      <div class="flex justify-between gap-3">
        <dt class="text-ink-soft">{{ isCurrentMonth ? '本月' : '' }}{{ name }}天数</dt>
        <dd class="num text-ink">{{ activity.activeDays }} / {{ activity.observedDays }} 天</dd>
      </div>
      <div class="flex justify-between gap-3">
        <dt class="text-ink-soft">日均{{ name }}</dt>
        <dd class="num text-ink">{{ activity.averageDailyCents === null ? '—' : formatYuan(activity.averageDailyCents) }}</dd>
      </div>
      <div v-if="activity.averageActiveDayCents !== null" class="flex justify-between gap-3">
        <dt class="text-ink-soft">有{{ name }}日的平均金额</dt>
        <dd class="num text-ink">{{ formatYuan(activity.averageActiveDayCents) }}</dd>
      </div>
      <div class="flex justify-between gap-3">
        <dt class="text-ink-soft">最高日{{ name }}</dt>
        <dd class="num text-ink">
          {{ activity.peakDay ? `${Number(activity.peakDay.date.slice(8, 10))} 日 · ${formatYuan(activity.peakDay.value)}` : '—' }}
        </dd>
      </div>
      <div v-if="side === 'expense' && activity.activeDays >= 2 && activity.leastDay" class="flex justify-between gap-3">
        <dt class="text-ink-soft">最低日支出（不含零）</dt>
        <dd class="num text-ink">{{ Number(activity.leastDay.date.slice(8, 10)) }} 日 · {{ formatYuan(activity.leastDay.value) }}</dd>
      </div>
      <template v-if="side === 'expense'">
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">无支出天数</dt>
          <dd class="num text-ink">{{ activity.noActivityDays }} 天</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">最长连续无支出</dt>
          <dd class="num text-ink">{{ activity.longestNoActivityStreak }} 天</dd>
        </div>
      </template>
    </dl>
    <p v-else class="machine pt-3">未来月份暂不统计消费天数。</p>
    <p v-if="isCurrentMonth" class="machine mt-3">天数和日均统计截至 {{ stats.today }}，不含未来日期。</p>
  </ReceiptPaper>
</template>
