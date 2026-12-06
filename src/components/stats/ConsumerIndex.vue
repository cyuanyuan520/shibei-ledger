<script setup lang="ts">
/** 消费指数：把当月支出拆成四项体检，配一枚人格印章和一句点评。 */
import { computed } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { consumerComment, consumerIndices, consumerPersona, type IndexReading } from '@/lib/indices'
import { useBudgets } from '@/composables/useBudgets'
import { useLedgerStore } from '@/stores/ledger'
import { monthPeriodLabel } from '@/lib/date'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import TickScale from '@/components/stats/TickScale.vue'

const props = defineProps<{ stats: StatsResponse }>()

const ledger = useLedgerStore()
/** 生存月数要用当月总预算；没设预算时由月度趋势兜底。 */
const page = useBudgets(() => props.stats.month)

const indices = computed(() => consumerIndices({
  expenseCents: props.stats.totals.expenseCents,
  smallExpenseCents: props.stats.smallExpenseCents,
  expenseByCategory: props.stats.expenseByCategory,
  netWorthCents: ledger.netWorthCents,
  budgetCents: page.view.value?.overall?.amountCents ?? null,
  monthlyTrend: props.stats.monthlyTrend,
  today: props.stats.today,
}))

/** 同一份账单每次打开都盖同一枚章、同一句点评：按当月笔数轮换文案。 */
const persona = computed(() => consumerPersona(indices.value))
const comment = computed(() => consumerComment(indices.value, props.stats.totals.count))

interface Row {
  key: string
  name: string
  hint: string
  reading: IndexReading
}

const rows = computed<Row[]>(() => [
  { key: 'engel', name: '恩格尔系数', hint: '餐饮 ÷ 总支出', reading: indices.value.engel },
  { key: 'hedonism', name: '享乐指数', hint: '（购物 + 娱乐）÷ 总支出', reading: indices.value.hedonism },
  { key: 'latte', name: '拿铁因子', hint: '单笔 ≤20 元合计 ÷ 总支出', reading: indices.value.latte },
  { key: 'survival', name: '生存月数', hint: '净资产 ÷ 月总预算；没设预算时 ÷ 有账目月份的月均支出', reading: indices.value.survival },
])
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead title="消费指数" :subtitle="monthPeriodLabel(stats.month)" align="between">
      <template #aside>
        <span
          v-if="persona"
          class="shrink-0 rotate-[-6deg] whitespace-nowrap border-2 border-ink/80 px-2 py-0.5 text-[0.6875rem] leading-none tracking-[0.12em] text-ink outline outline-1 outline-offset-2 outline-ink/40"
          data-stats-persona
        >{{ persona }}</span>
      </template>
    </ReceiptHead>
    <ReceiptRule class="mt-3" variant="perf" />

    <ul class="space-y-3 pt-3" data-stats-indices>
      <li v-for="(row, index) in rows" :key="row.key">
        <div class="flex items-baseline gap-2">
          <span class="machine shrink-0 text-[0.6875rem]">{{ String(index + 1).padStart(2, '0') }}</span>
          <span class="min-w-0 flex-1 truncate text-[0.8125rem] text-ink-soft">{{ row.name }}</span>
          <span class="num shrink-0 text-[0.875rem] text-ink">{{ row.reading.text }}</span>
          <span
            v-if="row.reading.label"
            class="shrink-0 border border-ink/30 px-1.5 py-0.5 text-[0.6875rem] leading-none text-ink-soft"
          >{{ row.reading.label }}</span>
        </div>
        <TickScale
          v-if="row.reading.bar !== null"
          class="mt-1.5"
          :value="row.reading.bar"
          :label="`${row.name} ${row.reading.text}${row.reading.label ? ` ${row.reading.label}` : ''}`"
        />
      </li>
    </ul>

    <template v-if="comment">
      <ReceiptRule class="mt-4" variant="perf" />
      <p class="machine mt-3 leading-relaxed" data-stats-comment>{{ comment }}</p>
    </template>

    <p v-if="page.error.value" class="machine mt-3 flex flex-wrap items-center gap-2">
      预算未能读取，生存月数按平均支出估算
      <button type="button" class="underline underline-offset-4" @click="page.load()">重试</button>
    </p>

    <details class="mt-4 text-[0.75rem] text-ink-soft">
      <summary class="min-h-8 cursor-pointer">查看计算方式</summary>
      <ul class="space-y-2 py-2 leading-relaxed">
        <li v-for="row in rows" :key="row.key">
          <span class="text-ink">{{ row.name }}</span> = {{ row.hint }}
        </li>
      </ul>
      <p class="machine pb-1 leading-relaxed">
        恩格尔 &lt;30% 富足｜30–39.9% 富裕｜40–49.9% 小康｜50–59.9% 温饱｜≥60% 贫困
      </p>
      <p class="machine pb-1 leading-relaxed">
        享乐 &lt;10% 极简｜10–24.9% 克制｜25–39.9% 适中｜≥40% 放纵
      </p>
      <p class="machine pb-1 leading-relaxed">
        拿铁 &lt;15% 整洁｜15–29.9% 正常｜30–49.9% 细碎｜≥50% 琐碎
      </p>
      <p class="machine pb-1 leading-relaxed">
        生存 &lt;1 告急｜1–2.9 偏紧｜3–5.9 稳妥｜6–11.9 充裕｜≥12 从容（月）
      </p>
      <p class="machine pb-1 leading-relaxed">
        分类按一级名称识别（餐饮 / 购物 / 娱乐），改名后不再计入；总支出为零、或没有净资产时显示 —。
      </p>
    </details>
  </ReceiptPaper>
</template>
