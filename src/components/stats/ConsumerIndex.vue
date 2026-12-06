<script setup lang="ts">
/** 消费指数：把当月支出的「性格」拆成四项体检，标签按固定分档给出。 */
import { computed } from 'vue'
import type { StatsResponse } from '@shared/contracts'
import { consumerIndices, type IndexReading } from '@/lib/indices'
import { useBudgets } from '@/composables/useBudgets'
import { useLedgerStore } from '@/stores/ledger'
import { monthPeriodLabel } from '@/lib/date'
import InkBar from '@/components/receipt/InkBar.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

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

interface Row {
  key: string
  name: string
  reading: IndexReading
}

const rows = computed<Row[]>(() => [
  { key: 'engel', name: '恩格尔系数', reading: indices.value.engel },
  { key: 'hedonism', name: '享乐指数', reading: indices.value.hedonism },
  { key: 'latte', name: '拿铁因子', reading: indices.value.latte },
  { key: 'survival', name: '生存月数', reading: indices.value.survival },
])
</script>

<template>
  <ReceiptPaper>
    <ReceiptHead title="消费指数" :subtitle="monthPeriodLabel(stats.month)" align="between" />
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
        <InkBar
          v-if="row.reading.bar !== null"
          class="mt-1.5"
          :height="2"
          :value="row.reading.bar"
          :label="`${row.name} ${row.reading.text}${row.reading.label ? ` ${row.reading.label}` : ''}`"
        />
      </li>
    </ul>

    <p v-if="page.error.value" class="machine mt-3 flex flex-wrap items-center gap-2">
      预算未能读取，生存月数按平均支出估算
      <button type="button" class="underline underline-offset-4" @click="page.load()">重试</button>
    </p>

    <details class="mt-4 text-[0.75rem] text-ink-soft">
      <summary class="min-h-8 cursor-pointer">查看计算方式</summary>
      <ul class="space-y-2 py-2 leading-relaxed">
        <li><span class="text-ink">恩格尔系数</span> = 餐饮支出 ÷ 总支出。看吃喝占掉多少。</li>
        <li><span class="text-ink">享乐指数</span> =（购物 + 娱乐）÷ 总支出。看花在开心上的比例。</li>
        <li><span class="text-ink">拿铁因子</span> = 单笔 20 元以内的支出合计 ÷ 总支出。看小钱漏了多少。</li>
        <li><span class="text-ink">生存月数</span> = 全部账户净资产 ÷ 当月总预算；没设预算时改用有账目的已结束月份的月均支出。</li>
      </ul>
      <p class="machine pb-1 leading-relaxed">
        恩格尔 ≥60% 贫困｜50–59.9% 温饱｜40–49.9% 小康｜30–39.9% 富裕｜&lt;30% 富足
      </p>
      <p class="machine pb-1 leading-relaxed">
        享乐 &lt;10% 苦行僧｜10–24.9% 克制｜25–39.9% 均衡｜≥40% 及时行乐
      </p>
      <p class="machine pb-1 leading-relaxed">
        拿铁 &lt;15% 极简｜15–29.9% 正常｜30–49.9% 琐碎｜≥50% 蚂蚁搬家
      </p>
      <p class="machine pb-1 leading-relaxed">
        生存 &lt;1 个月 告急｜1–2.9 个月 偏紧｜3–5.9 个月 安全｜≥6 个月 从容
      </p>
      <p class="machine pb-1 leading-relaxed">三项占比按一级分类名称识别（餐饮 / 购物 / 娱乐），改名后不再计入。</p>
      <p class="machine pb-1 leading-relaxed">总支出为零、或没有净资产时显示 —。</p>
    </details>
  </ReceiptPaper>
</template>
