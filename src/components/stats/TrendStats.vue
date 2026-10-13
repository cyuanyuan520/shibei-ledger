<script setup lang="ts">
import { computed } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { formatSignedYuan, formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { monthPeriodLabel, monthShortName, receiptCode } from '@/lib/date'
import { sideAmount, type StatsSide } from '@/lib/statistics'
import InkBar from '@/components/receipt/InkBar.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

const props = defineProps<{ stats: StatsResponse; side: StatsSide; ready: boolean }>()
const months = defineModel<number>('months', { required: true })

const name = computed(() => props.side === 'expense' ? '支出' : '收入')
const isCurrentMonth = computed(() => props.stats.month === props.stats.today.slice(0, 7))
const peak = computed(() => Math.max(0, ...props.stats.monthlyTrend.map((point) => sideAmount(point, props.side))))
const completed = computed(() =>
  props.stats.monthlyTrend.filter((point) => point.month < props.stats.today.slice(0, 7)))
const completedAverage = computed(() => completed.value.length === 0 ? null
  : Math.round(completed.value.reduce((sum, point) => sum + sideAmount(point, props.side), 0) / completed.value.length))
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead
      :title="`月度${name}趋势`"
      :subtitle="`截至 ${monthPeriodLabel(stats.month)}`"
      align="between"
      :code="`${receiptCode(stats.month)}-T`"
    />
    <ReceiptRule class="mt-4" variant="perf" />

    <div class="flex min-h-9 items-center justify-between gap-3 pt-3">
      <p class="machine">含所选月份</p>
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
      <ul class="space-y-3 pt-3">
        <li v-for="point in stats.monthlyTrend" :key="point.month">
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

      <p class="machine mt-3 leading-relaxed">
        近 {{ stats.monthlyTrend.length }} 个月，最长条对应最高月金额 {{ formatYuanWithSymbol(peak) }}
      </p>
      <p v-if="isCurrentMonth" class="machine mt-1">所选月份尚未结束，请结合上月同期对比查看。</p>

      <div v-if="completedAverage !== null" class="mt-3 flex justify-between gap-3 text-[0.8125rem]">
        <span class="text-ink-soft">完整月份平均{{ name }}</span>
        <span class="num text-ink">{{ formatYuan(completedAverage) }}</span>
      </div>
      <p v-if="completedAverage !== null" class="machine mt-1">按范围内已结束月份计算，含无账目月份。</p>

      <details class="mt-4 text-[0.75rem] text-ink-soft">
        <summary class="min-h-8 cursor-pointer">查看各月收支与结余</summary>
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
              <tr v-for="point in stats.monthlyTrend" :key="point.month">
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
