<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CategoryShareDto, StatsResponse } from '@shared/contracts'
import { formatYuan } from '@/lib/money'
import { formatPercent, type StatsSide } from '@/lib/statistics'
import { donutTone } from '@/lib/chart'
import { monthPeriodLabel, receiptCode } from '@/lib/date'
import DonutChart from '@/components/stats/DonutChart.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'

const props = defineProps<{ stats: StatsResponse; side: StatsSide }>()

/** 圆环最多分几块，多出来的合并为「其他」。块数少一些，深浅更好分辨。 */
const SLICES = 4

const expanded = ref(false)
const activeKey = ref<string | null>(null)

const name = computed(() => props.side === 'expense' ? '支出' : '收入')
const code = computed(() => `${receiptCode(props.stats.month)}-S`)
const all = computed(() => props.side === 'expense' ? props.stats.expenseByCategory : props.stats.incomeByCategory)
const totalCents = computed(() => props.side === 'expense' ? props.stats.totals.expenseCents : props.stats.totals.incomeCents)
const totalCount = computed(() => props.stats.counts[props.side])
const largestCents = computed(() => props.side === 'expense'
  ? props.stats.largestExpenseCents : props.stats.largestIncomeCents)

const keyOf = (item: CategoryShareDto): string => item.categoryId ?? 'uncategorized'
const byAmount = computed(() => [...all.value].sort((a, b) => b.amountCents - a.amountCents))

/** 合并进「其他」的分类，展开时按金额列出。 */
const members = computed(() => byAmount.value.slice(SLICES))

/** 圆环与图例共用同一份数据：图例列什么，圆环就画什么，顺序也一致。 */
const slices = computed(() => {
  const ranked = byAmount.value.slice(0, SLICES).map((item) => ({
    key: keyOf(item),
    name: item.name,
    amountCents: item.amountCents,
    share: item.share,
  }))
  if (members.value.length > 0) {
    ranked.push({
      key: 'other',
      name: `其他 ${members.value.length} 项`,
      amountCents: members.value.reduce((sum, item) => sum + item.amountCents, 0),
      share: members.value.reduce((sum, item) => sum + item.share, 0),
    })
  }
  // 墨色按占比排名分配：最大的最深，与圆环从 12 点起的顺序一致。
  return [...ranked]
    .sort((a, b) => b.share - a.share)
    .map((item, index) => ({ ...item, tone: donutTone(index) }))
})

/** 圆心跟随选中项，未选中时显示占比最大的一项。 */
const focused = computed(() =>
  slices.value.find((slice) => slice.key === activeKey.value) ?? slices.value[0] ?? null)

function toggle(key: string): void {
  activeKey.value = activeKey.value === key ? null : key
}

watch(() => [props.side, props.stats.month], () => {
  expanded.value = false
  activeKey.value = null
})
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead :title="`${name}分类占比`" :subtitle="monthPeriodLabel(stats.month)" align="between" :code="code" />
    <ReceiptRule class="mt-3" variant="perf" />

    <p class="machine pt-3">{{ all.length }} 个分类 · {{ totalCount }} 笔</p>

    <p v-if="all.length === 0" class="machine py-6 text-center">这个月没有{{ name }}</p>

    <template v-else>
      <DonutChart
        class="mx-auto mt-4 size-[7.25rem]"
        :segments="slices"
        :active-key="activeKey"
        :center-top="focused?.name ?? ''"
        :center-bottom="formatPercent(focused?.share ?? 0)"
        :label="`${monthPeriodLabel(stats.month)}${name}分类占比：${slices.map((slice) => `${slice.name} ${formatPercent(slice.share)}`).join('，')}`"
      />

      <ul class="mt-4 space-y-1.5">
        <li v-for="slice in slices" :key="slice.key">
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-[3px] py-1.5 text-left focus-visible:[outline-offset:2px]"
            :aria-pressed="activeKey === slice.key"
            @click="toggle(slice.key)"
          >
            <span class="flex size-3.5 shrink-0 items-center justify-center" :style="{ opacity: activeKey !== null && activeKey !== slice.key ? 0.35 : 1 }">
              <svg class="size-3.5" viewBox="0 0 10 10" aria-hidden="true">
                <rect width="10" height="10" :style="{ fill: slice.tone.color, fillOpacity: activeKey === slice.key ? 1 : slice.tone.opacity }" />
                <rect width="10" height="10" fill="none" stroke-width="1" class="stroke-ink/25" />
              </svg>
            </span>
            <span class="min-w-0 flex-1 truncate text-[0.8125rem] leading-tight text-ink" :class="activeKey === slice.key ? 'font-medium' : ''">
              {{ slice.name }}
            </span>
            <span class="num shrink-0 text-[0.8125rem] leading-tight text-ink">{{ formatYuan(slice.amountCents) }}</span>
            <span class="num w-11 shrink-0 text-right text-[0.75rem] leading-tight text-ink-soft">{{ formatPercent(slice.share) }}</span>
          </button>
        </li>

        <template v-if="expanded">
          <li v-for="item in members" :key="keyOf(item)" class="flex items-baseline gap-2 pl-[1.375rem]">
            <span class="min-w-0 flex-1 truncate text-[0.75rem] leading-tight text-ink-soft">{{ item.name }}</span>
            <span class="num shrink-0 text-[0.75rem] leading-tight text-ink-soft">{{ formatYuan(item.amountCents) }}</span>
            <span class="num w-11 shrink-0 text-right text-[0.75rem] leading-tight text-ink-soft">{{ formatPercent(item.share) }}</span>
          </li>
        </template>
      </ul>

      <p class="machine mt-3 leading-relaxed">墨色越深表示占比越大，点分类可与圆环对照。</p>

      <Button
        v-if="members.length > 0"
        variant="outline"
        size="sm"
        class="mt-3 w-full"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{ expanded ? '收起分类' : `查看其余 ${members.length} 个分类` }}
      </Button>

      <ReceiptRule class="mt-4" variant="solid" />
      <dl class="space-y-2 pt-3 text-[0.8125rem]">
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">{{ name }}合计</dt>
          <dd class="num text-ink">{{ formatYuan(totalCents) }}</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">平均每笔{{ name }}</dt>
          <dd class="num text-ink">{{ totalCount > 0 ? formatYuan(Math.round(totalCents / totalCount)) : '—' }}</dd>
        </div>
        <div class="flex justify-between gap-3">
          <dt class="text-ink-soft">最大单笔{{ name }}</dt>
          <dd class="num text-ink">{{ totalCount > 0 ? formatYuan(largestCents) : '—' }}</dd>
        </div>
      </dl>
    </template>
  </ReceiptPaper>
</template>
