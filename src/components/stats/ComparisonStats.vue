<script setup lang="ts">
import { computed } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { formatSignedYuan, formatYuan } from '@/lib/money'
import { changeRatio, formatPercent, sideAmount, type StatsSide } from '@/lib/statistics'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

const props = defineProps<{ stats: StatsResponse; side: StatsSide }>()

const name = computed(() => props.side === 'expense' ? '支出' : '收入')
const comparison = computed(() => props.stats.comparison)
const changes = computed(() => (props.side === 'expense'
  ? comparison.value?.expenseChanges : comparison.value?.incomeChanges)?.slice(0, 4) ?? [])

/** 主行跟开关走，结余只作为对比参考。 */
const sideRow = computed(() => {
  const current = comparison.value
  if (!current) return null
  const now = sideAmount(current.current, props.side)
  const before = sideAmount(current.previous, props.side)
  return { now, before, difference: now - before, ratio: changeRatio(now, before) }
})

const balanceRow = computed(() => {
  const current = comparison.value
  if (!current) return null
  return {
    now: current.current.balanceCents,
    before: current.previous.balanceCents,
    difference: current.current.balanceCents - current.previous.balanceCents,
  }
})

function period(from: string, to: string): string {
  const year = from.slice(0, 4) === props.stats.month.slice(0, 4) ? '' : `${from.slice(0, 4)}年`
  return `${year}${Number(from.slice(5, 7))}月${Number(from.slice(8, 10))}–${Number(to.slice(8, 10))}日`
}
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead :title="stats.month === stats.today.slice(0, 7) ? '上月同期对比' : '上月对比'" align="between" />
    <ReceiptRule class="mt-4" variant="perf" />

    <template v-if="comparison && sideRow">
      <div class="machine flex flex-wrap justify-between gap-x-3 gap-y-1 pt-3">
        <span>本期 {{ period(comparison.currentFrom, comparison.currentTo) }}</span>
        <span>上期 {{ period(comparison.previousFrom, comparison.previousTo) }}</span>
      </div>

      <div class="pt-4">
        <div class="flex items-baseline justify-between gap-3">
          <span class="text-[0.875rem] text-ink-soft">{{ name }}增减</span>
          <span class="num text-[1.125rem] text-ink">{{ formatSignedYuan(sideRow.difference) }}</span>
        </div>
        <p class="machine mt-1 text-right">
          {{ formatYuan(sideRow.before) }} → {{ formatYuan(sideRow.now) }}
          <template v-if="sideRow.ratio !== null">· {{ formatPercent(sideRow.ratio, true) }}</template>
          <template v-else>· {{ comparison.mode === 'same-period' ? '上月同期为零' : '上月为零' }}</template>
        </p>
      </div>

      <ReceiptRule class="mt-4" variant="solid" />
      <dl class="space-y-2 pt-3 text-[0.8125rem]">
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">{{ comparison.mode === 'same-period' ? '同期结余' : '当月结余' }}</dt>
          <dd class="num text-ink">{{ formatSignedYuan(balanceRow!.now) }}</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">结余增减</dt>
          <dd class="num text-ink">{{ formatSignedYuan(balanceRow!.difference) }}</dd>
        </div>
      </dl>

      <ReceiptRule class="mt-4" variant="solid" />
      <p class="pt-3 text-[0.8125rem] text-ink">{{ name }}变化排行</p>
      <ul v-if="changes.length > 0" class="space-y-3 pt-3">
        <li
          v-for="item in changes"
          :key="item.categoryId ?? 'uncategorized'"
          class="flex items-baseline justify-between gap-3 text-[0.8125rem]"
        >
          <span class="min-w-0 truncate text-ink-soft">{{ item.name }}</span>
          <div class="shrink-0 text-right">
            <span class="num text-ink">{{ formatSignedYuan(item.currentCents - item.previousCents) }}</span>
            <p class="machine mt-1">{{ formatYuan(item.previousCents) }} → {{ formatYuan(item.currentCents) }}</p>
          </div>
        </li>
      </ul>
      <p v-else class="machine pt-3">分类金额无变化</p>
    </template>


    <p v-else class="machine pt-4 leading-relaxed">
      {{ stats.month > stats.today.slice(0, 7) ? '月份未开始，暂无对比' : stats.month === stats.today.slice(0, 7) ? '上月同期无收支记录' : '上月无收支记录' }}
    </p>
  </ReceiptPaper>
</template>
