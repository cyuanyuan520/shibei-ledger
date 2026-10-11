<script setup lang="ts">
/**
 * 概览页的预算进度小票。
 *
 * ── 为什么只在有预算时才出现 ──
 *
 * 没设预算时显示一张全是「未设置」的票，只是在每个月的概览页上
 * 多占一屏 —— 而它没有回答任何问题。设过预算的人自然会再设，
 * 没设过的人在设置页里能看到入口。
 *
 * ── 这是第三种「满幅」 ──
 *
 * 统计页上有两种满幅（占比 = 各项之和，趋势 = 最高的那个月），
 * 这里的第三种是「额度本身」。三者不能混，所以这一张的位置很关键：
 * 它在**概览页**、抬头写着「预算」、每一行都带百分比 ——
 * 这三件事一起把它的标尺说清楚了。统计页上的墨条不在这张票附近，
 * 所以两种标尺不会在同一眼里打架。
 *
 * ── 超支只是一个负数 ──
 *
 * 进度条封顶在 100%（条不可能画出比满更长），但数字继续说实话：
 * 超出的部分用「已超出 X」单独一行写出来。只用条的话，花了 150% 和
 * 花了 100% 长得一模一样 —— 而这两件事差着 50% 的钱。
 */
import { computed, watch } from 'vue'
import type { BudgetDto, BudgetsResponse } from '@shared/contracts'
import { useResource } from '@/composables/useResource'
import { formatYuan } from '@/lib/money'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'
import InkBar from '@/components/receipt/InkBar.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'

const props = defineProps<{ month: string; code: string }>()
const ledger = useLedgerStore()

const page = useResource(async () => {
  const requested = props.month
  const result = await queries.budgets(requested)
  return { month: requested, result }
})

const view = computed<BudgetsResponse | null>(() =>
  page.data.value !== null && page.data.value.month === props.month ? page.data.value.result : null,
)

watch(
  [() => props.month, () => ledger.revision],
  () => void page.load(),
  { immediate: true },
)

const rows = computed(() => {
  const current = view.value
  if (current === null) return []
  return current.categories
})

const hasAny = computed(() => view.value !== null && (view.value.overall !== null || rows.value.length > 0))

/** 条画到 100% 为止，超出的部分由数字承担 */
function ratio(budget: BudgetDto): number {
  if (budget.amountCents <= 0) return 0
  return Math.min(1, budget.spentCents / budget.amountCents)
}

function percentValue(budget: BudgetDto): string {
  if (budget.amountCents <= 0) return '—'
  return `${Math.round((budget.spentCents / budget.amountCents) * 100)}%`
}
</script>

<template>
  <!-- 读不到就不画这张票。预算不是账本的主体，为它显示一个错误态会喧宾夺主 ——
       而「概览页没有预算」与「预算读取失败」在这里的后果是一样的：
       去设置页看一眼就知道了。 -->
  <section v-if="hasAny && view" class="receipt">
    <div class="receipt-paper tear" aria-hidden="true" />
    <div class="receipt-body px-5 py-4">
      <ReceiptHead title="预算" :subtitle="`${code.slice(0, 4)} 年 ${Number(code.slice(4, 6))} 月`" align="between" :code="`${code}-B`" />

      <div class="pt-4">
        <ReceiptRule variant="perf" />
      </div>

      <!-- 总预算 -->
      <div v-if="view.overall" class="pt-4">
        <div class="flex items-baseline justify-between gap-3">
          <span class="text-[0.9375rem] text-ink">整月总额</span>
          <span class="num text-[0.9375rem] text-ink">
            {{ formatYuan(view.overall.spentCents) }}
            <span class="text-ink-faint">/ {{ formatYuan(view.overall.amountCents) }}</span>
          </span>
        </div>
        <div class="mt-2 flex items-center gap-2">
          <InkBar
            class="flex-1"
            :height="6"
            :value="ratio(view.overall)"
            :label="`整月预算已用 ${percentValue(view.overall)}`"
          />
          <span class="num w-11 shrink-0 text-right text-[0.75rem] leading-none text-ink-soft">
            {{ percentValue(view.overall) }}
          </span>
        </div>
        <p class="machine mt-1.5">
          <template v-if="view.overall.remainingCents >= 0">
            还可以花 {{ formatYuan(view.overall.remainingCents) }}
          </template>
          <template v-else>已超出 {{ formatYuan(-view.overall.remainingCents) }}</template>
        </p>
      </div>

      <!-- 分类预算 -->
      <template v-if="rows.length > 0">
        <div class="pt-4">
          <ReceiptRule variant="solid" />
        </div>

        <ul class="space-y-3.5 pt-4">
          <li v-for="budget in rows" :key="budget.id">
            <div class="flex items-baseline justify-between gap-3">
              <span class="truncate text-[0.875rem] text-ink">{{ budget.categoryName }}</span>
              <span class="num shrink-0 text-[0.875rem] text-ink">
                {{ formatYuan(budget.spentCents) }}
                <span class="text-ink-faint">/ {{ formatYuan(budget.amountCents) }}</span>
              </span>
            </div>
            <div class="mt-1.5 flex items-center gap-2">
              <InkBar
                class="flex-1"
                :height="4"
                :value="ratio(budget)"
                :label="`${budget.categoryName} 预算已用 ${percentValue(budget)}`"
              />
              <span class="num w-11 shrink-0 text-right text-[0.75rem] leading-none text-ink-soft">
                {{ percentValue(budget) }}
              </span>
            </div>
            <p v-if="budget.remainingCents < 0" class="machine mt-1">
              已超出 {{ formatYuan(-budget.remainingCents) }}
            </p>
          </li>
        </ul>
      </template>

      <div class="pt-4">
        <ReceiptRule variant="perf" />
      </div>

      <p class="machine pt-3 leading-relaxed">
        满幅 = 这个月设定的额度<br />
        超出的部分进度条画不出来，看上面的数字
      </p>
    </div>
  </section>
</template>
