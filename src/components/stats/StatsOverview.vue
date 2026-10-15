<script setup lang="ts">
import { computed } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { formatYuan } from '@/lib/money'
import { vAmountChange } from '@/lib/motion'
import { analyzeDays, formatPercent, type StatsSide } from '@/lib/statistics'
import { monthPeriodLabel, receiptCode } from '@/lib/date'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

const props = defineProps<{ stats: StatsResponse; side: StatsSide }>()

const savingRate = computed(() => props.stats.totals.incomeCents > 0
  ? props.stats.totals.balanceCents / props.stats.totals.incomeCents : null)

/** 所选收支类型的日均，切换开关时这一格立即变化。 */
const dailyCents = computed(() => analyzeDays(props.stats.daily, props.side, props.stats.today).averageDailyCents)

/** 选中列加下划线并加深，未选中列退到次要色。 */
function emphasis(active: boolean): string {
  return active ? 'border-ink text-ink' : 'border-transparent text-ink-soft'
}
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead :title="monthPeriodLabel(stats.month)" align="between" :code="receiptCode(stats.month)" />
    <ReceiptRule class="mt-3" variant="perf" />

    <dl class="grid grid-cols-3 gap-2 pt-3">
      <div
        class="border-b-2 pb-1"
        :class="emphasis(side === 'expense')"
      >
        <dt class="text-[0.75rem]" :class="side === 'expense' ? 'font-medium' : ''">支出</dt>
        <dd v-amount-change="stats.totals.expenseCents" class="num mt-1 break-all text-[0.875rem]">{{ formatYuan(stats.totals.expenseCents) }}</dd>
        <dd class="machine mt-1 text-[0.6875rem] tracking-normal">{{ stats.counts.expense }} 笔</dd>
      </div>
      <div class="border-b-2 pb-1 text-center" :class="emphasis(side === 'income')">
        <dt class="text-[0.75rem]" :class="side === 'income' ? 'font-medium' : ''">收入</dt>
        <dd v-amount-change="stats.totals.incomeCents" class="num mt-1 break-all text-[0.875rem]">{{ formatYuan(stats.totals.incomeCents) }}</dd>
        <dd class="machine mt-1 text-[0.6875rem] tracking-normal">{{ stats.counts.income }} 笔</dd>
      </div>
      <div class="border-b-2 border-transparent pb-1 text-right text-ink-soft">
        <dt class="text-[0.75rem]">结余</dt>
        <dd class="num mt-1 break-all text-[0.875rem] text-ink">{{ stats.totals.balanceCents < 0 ? '−' : '+' }}{{ formatYuan(stats.totals.balanceCents) }}</dd>
        <dd class="machine mt-1 text-[0.6875rem] tracking-normal">结余率 {{ savingRate === null ? '—' : formatPercent(savingRate, true) }}</dd>
      </div>
    </dl>

    <p class="machine mt-2">
      {{ side === 'expense' ? '支出' : '收入' }}日均 {{ dailyCents === null ? '—' : formatYuan(dailyCents) }}
      · 转账 {{ stats.counts.transfer }} 笔
    </p>
    <p v-if="stats.futureRecordCount > 0" class="machine mt-1">含 {{ stats.futureRecordCount }} 笔未来日期账目</p>
    <p v-if="stats.totals.count === 0" class="machine mt-1">暂无账目</p>
  </ReceiptPaper>
</template>
