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
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead :title="comparison?.mode === 'same-period' ? `与上月同期对比` : `与上月对比`" align="between" />
    <ReceiptRule class="mt-4" variant="perf" />

    <template v-if="comparison && sideRow">
      <p class="machine pt-3 leading-relaxed">
        {{ name }} {{ comparison.currentFrom }} 至 {{ comparison.currentTo }}<br />
        对比 {{ comparison.previousFrom }} 至 {{ comparison.previousTo }}
      </p>
      <p v-if="comparison.mode === 'same-period'" class="machine mt-1">按相同天数比较，不含之后日期的账目。</p>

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
          <dt class="text-ink-soft">同期结余</dt>
          <dd class="num text-ink">{{ formatSignedYuan(balanceRow!.now) }}</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">结余增减</dt>
          <dd class="num text-ink">{{ formatSignedYuan(balanceRow!.difference) }}</dd>
        </div>
      </dl>

      <ReceiptRule class="mt-4" variant="solid" />
      <p class="pt-3 text-[0.8125rem] text-ink">{{ name }}变化最大的分类</p>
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
      <p v-else class="machine pt-3">各分类金额与上月一致。</p>
    </template>


    <p v-else class="machine pt-4 leading-relaxed">
      {{ stats.month > stats.today.slice(0, 7) ? '未来月份暂不做上月对比。' : '上月可比期间没有收支记录，暂不计算增减。' }}
    </p>
  </ReceiptPaper>
</template>
