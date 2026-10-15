<script setup lang="ts">
import { computed } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { analyzeDays, type StatsSide } from '@/lib/statistics'
import { formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { monthPeriodLabel, receiptCode } from '@/lib/date'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

const props = defineProps<{ stats: StatsResponse; side: StatsSide }>()

const name = computed(() => props.side === 'expense' ? '支出' : '收入')
const activity = computed(() => analyzeDays(props.stats.daily, props.side, props.stats.today))
const weekdayPeak = computed(() => Math.max(1, ...activity.value.weekdays.map((day) => day.averageCents)))
const weekdayTop = computed(() => activity.value.weekdays.reduce((best, day) =>
  day.averageCents > best.averageCents ? day : best,
))
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead :title="`按星期统计${name}`" :subtitle="monthPeriodLabel(stats.month)" align="between" :code="`${receiptCode(stats.month)}-W`" />
    <ReceiptRule class="mt-4" variant="perf" />

    <div
      class="mt-5 flex h-16 items-end gap-1.5"
      role="img"
      :aria-label="`按星期统计${name}日均金额：${activity.weekdays.map((day) => `周${day.label} ${formatYuan(day.averageCents)} 元`).join('，')}`"
    >
      <div
        v-for="day in activity.weekdays"
        :key="day.label"
        class="stats-bar flex min-h-[2px] flex-1 items-end"
        :style="{ height: `max(2px, ${day.averageCents / weekdayPeak * 100}%)` }"
      >
        <span class="h-full w-full" :class="day.amountCents > 0 ? 'bg-ink' : 'bg-rule-soft'" />
      </div>
    </div>

    <div class="machine mt-2 flex gap-1.5">
      <span v-for="day in activity.weekdays" :key="day.label" class="flex-1 text-center">{{ day.label }}</span>
    </div>

    <p class="machine mt-3">柱高为各星期的日均金额</p>
    <p v-if="weekdayTop.amountCents > 0" class="mt-3 text-[0.8125rem] text-ink">
      周{{ weekdayTop.label }}日均{{ name }}最高：{{ formatYuanWithSymbol(weekdayTop.averageCents) }}
    </p>

    <details class="mt-3 text-[0.75rem] text-ink-soft">
      <summary class="min-h-8 cursor-pointer">查看星期明细</summary>
      <p class="machine pb-2">日均 = 合计 ÷ 该星期已过天数</p>
      <table class="mt-2 w-full text-left">
        <thead class="machine">
          <tr>
            <th class="pb-2 font-normal">星期</th>
            <th class="pb-2 text-right font-normal">天数</th>
            <th class="pb-2 text-right font-normal">合计</th>
            <th class="pb-2 text-right font-normal">日均</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="day in activity.weekdays" :key="day.label">
            <th class="py-1 font-normal">周{{ day.label }}</th>
            <td class="num text-right">{{ day.days }}</td>
            <td class="num text-right">{{ formatYuan(day.amountCents) }}</td>
            <td class="num text-right">{{ day.days > 0 ? formatYuan(day.averageCents) : '—' }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </ReceiptPaper>
</template>
