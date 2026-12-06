<script setup lang="ts">
import { computed } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { formatSignedYuan, formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { monthPeriodLabel, monthShortName } from '@/lib/date'
import { sideAmount, type StatsSide } from '@/lib/statistics'
import InkBar from '@/components/receipt/InkBar.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

const props = defineProps<{ stats: StatsResponse; side: StatsSide; ready: boolean }>()
const months = defineModel<number>('months', { required: true })

const name = computed(() => props.side === 'expense' ? '支出' : '收入')
const currentMonth = computed(() => props.stats.today.slice(0, 7))
const isCurrentMonth = computed(() => props.stats.month === currentMonth.value)

/** 开头的空月份不占位置；整段都没账目时一行也不列。 */
const points = computed(() => {
  const trend = props.stats.monthlyTrend
  const first = trend.findIndex((point) => point.expenseCents > 0 || point.incomeCents > 0)
  return first < 0 ? [] : trend.slice(first)
})
const peak = computed(() => Math.max(0, ...points.value.map((point) => sideAmount(point, props.side))))
/** 月均只用有账目的已结束月份，空月份不拉低平均值。 */
const completedAverage = computed(() => {
  const done = points.value.filter((point) => point.month < currentMonth.value
    && (point.expenseCents > 0 || point.incomeCents > 0))
  return done.length === 0 ? null
    : Math.round(done.reduce((sum, point) => sum + sideAmount(point, props.side), 0) / done.length)
})
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead
      :title="`月度${name}趋势`"
      :subtitle="`截至 ${monthPeriodLabel(stats.month)}`"
      align="between"
    />
    <ReceiptRule class="mt-4" variant="perf" />

    <div class="flex min-h-9 items-center justify-between gap-3 pt-3">
      <p class="machine">趋势范围</p>
      <select
        v-model.number="months"
        aria-label="趋势范围"
        class="min-h-9 rounded-[4px] border border-ink/20 bg-paper px-2 text-[0.75rem] text-ink"
      >
        <option :value="6">近 6 个月</option>
        <option :value="12">近 12 个月</option>
      </select>
    </div>

    <template v-if="ready">
      <ul v-if="points.length > 0" class="space-y-3 pt-3">
        <li v-for="point in points" :key="point.month">
          <div
            class="flex items-baseline justify-between gap-3 text-[0.8125rem]"
            :class="point.month === stats.month ? 'text-ink' : 'text-ink-soft'"
          >
            <span>
              {{ point.month.slice(0, 4) }} 年 {{ monthShortName(point.month) }}<span
                v-if="point.month === stats.month && isCurrentMonth" class="machine ml-1.5">本月</span>
            </span>
            <span class="num shrink-0">{{ formatYuan(sideAmount(point, side)) }}</span>
          </div>
          <InkBar
            class="mt-1.5"
            :height="4"
            :value="sideAmount(point, side) / Math.max(1, peak)"
            :label="`${monthPeriodLabel(point.month)}${name} ${formatYuan(sideAmount(point, side))} 元`"
          />
        </li>
      </ul>
      <p v-else class="machine pt-3">所选范围内没有账目</p>

      <p class="machine mt-3">
        最高月金额 {{ formatYuanWithSymbol(peak) }}
      </p>
      <p v-if="isCurrentMonth" class="machine mt-1">本月尚未结束</p>

      <div v-if="completedAverage !== null" class="mt-3 flex justify-between gap-3 text-[0.8125rem]">
        <span class="text-ink-soft">月均{{ name }}</span>
        <span class="num text-ink">{{ formatYuan(completedAverage) }}</span>
      </div>

      <details class="mt-4 text-[0.75rem] text-ink-soft">
        <summary class="min-h-8 cursor-pointer">查看月度明细</summary>
        <p v-if="completedAverage !== null" class="machine pb-2">月均只算有账目的已结束月份；没有账目的开头月份不列出。</p>
        <div class="overflow-x-auto pt-2">
          <table class="w-full whitespace-nowrap text-right">
            <thead class="machine">
              <tr>
                <th class="py-2 text-left font-normal">月份</th>
                <th class="px-2 py-2 font-normal">支出</th>
                <th class="px-2 py-2 font-normal">收入</th>
                <th class="py-2 font-normal">结余</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="point in points" :key="point.month">
                <th class="py-1 text-left font-normal">{{ point.month }}</th>
                <td class="num px-2">{{ formatYuan(point.expenseCents) }}</td>
                <td class="num px-2">{{ formatYuan(point.incomeCents) }}</td>
                <td class="num">{{ formatSignedYuan(point.balanceCents) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </template>

    <p v-else class="machine py-6 text-center" role="status">正在加载趋势…</p>
  </ReceiptPaper>
</template>
