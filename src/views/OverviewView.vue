<script setup lang="ts">
/**
 * 概览 —— 一张月结小票。
 *
 * 整页是一张票：居中店名 → 支出/收入 → 结算双线 → 反白结余 → 明细 → 页脚条码。
 *
 * ── 支出为什么要带减号 ──
 *
 *   支出            −712.50
 *   收入         +18,500.00
 *   ═════════════════════════
 *   结余          17,787.50
 *
 * 上面两行**加起来正好是下面那个数**。这不是排版偏好：小票的全部价值
 * 就是能竖着读成一列算术，而只要有一行的符号不对，这一列就退化成
 * 三个碰巧排在一起的数字。所以支出是负的，哪怕它在语义上「是正数的支出额」。
 *
 * ── 反白块只出现一次 ──
 *
 * 结余用黑底白字。收据打印机只有黑白两色，反白是它能做到的最强对比，
 * 所以它必须留给唯一一个最重要的数。用第二次就不再是重点了。
 */
import { computed, onMounted, ref, watch } from 'vue'
import ReceiptFoot from '@/components/receipt/ReceiptFoot.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptLine from '@/components/receipt/ReceiptLine.vue'
import BudgetReceipt from '@/components/BudgetReceipt.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import ReceiptTotal from '@/components/receipt/ReceiptTotal.vue'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { openTxnSheetForEdit } from '@/composables/useTxnSheet'
import { useResource } from '@/composables/useResource'
import { receiptCode, toMonthKey } from '@/lib/date'
import { formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'

const ledger = useLedgerStore()

const month = ref(toMonthKey(new Date()))

/** 票面上列出的最近几笔。概览要回答的是「这个月怎么样」，不是流水全貌。 */
const RECENT = 5

/**
 * 月份与它的载荷绑成一个单元。
 *
 * 月份是同步变化的，而响应是异步到达的 —— 分开就会出现
 * 「四月的抬头配三月的数字」，而那是页面在笃定地展示一个错的东西。
 * 冷启动的 Neon 上这个窗口有 3 秒以上。
 */
const page = useResource(
  async () => {
    const requested = month.value
    const summary = await queries.summary(requested, RECENT)
    return { month: requested, summary }
  },
  /*
   * 缓存键。含**全部会改变响应内容的参数**：月份与 RECENT 窗口。
   * 少一个不会报错，只会拿另一个月的数字冒充这个月的。
   */
  () => `summary:${month.value}:${RECENT}`,
)

const current = computed(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value : null,
)

const loadingCurrent = computed(() => current.value === null && page.error.value === null)

const summary = computed(() => current.value?.summary ?? null)
const totals = computed(() => summary.value?.totals ?? null)
const recent = computed(() => summary.value?.recent ?? [])

/** 已经是本月时，抬头不写「本月」二字 —— 票头写的是这张票覆盖的期间 */
const isCurrentMonth = computed(() => month.value === toMonthKey(new Date()))

const year = computed(() => Number(month.value.slice(0, 4)))
const monthNumber = computed(() => Number(month.value.slice(5, 7)))

/** 票头副标题：2026 年 10 月 月结单 */
const subtitle = computed(() => `${year.value} 年 ${monthNumber.value} 月`)

/**
 * 单号。小票上总有一个编号，而这个编号是真的 —— 它就是月份本身：
 * 同一个月永远得到同一张票，换一个月就是另一个编号，条码也跟着变。
 *
 * 把「月结单」三个字并进这一行，而不是让它在副标题里再写一次：
 * `2026 年 10 月 月结单` 里会出现两个「月」，读起来像打错了。
 */
const code = computed(() => `月结单 NO.${receiptCode(month.value)}`)

const averageLabel = computed(() => {
  const cents = summary.value?.averageDailyExpenseCents
  if (cents === undefined) return null
  // 一笔都没有时它没有分母，「日均支出 0.00」会被读成一个算出来的结果
  if (summary.value?.totals.count === 0) return null
  return formatYuan(cents)
})

/** 零不加号：「−0.00」与「+0.00」都是零，而负零看起来像算错了。 */
function signedYuan(cents: number, sign: string): string {
  return (cents === 0 ? '' : sign) + formatYuan(cents)
}

/** 页脚的机器信息行 */
const footLines = computed(() => {
  if (totals.value === null) return []
  const lines = [
    isCurrentMonth.value ? `本月共 ${totals.value.count} 笔` : `共 ${totals.value.count} 笔`,
  ]
  if (averageLabel.value !== null) lines.push(`日均支出 ${averageLabel.value}`)
  return lines
})

function reload(): void {
  void page.load()
}

watch(month, reload, { immediate: true })
watch(() => ledger.revision, reload)

/**
 * 净资产取自账户接口，只有 ledger.ensure() 会去取。
 * 不在这里调用，本页单看永远是 0，那一行就不显示；
 * 而先去过设置页或打开过记一笔再回来又是好的，换个入口就复现不了。
 */
onMounted(() => {
  void ledger.ensure()
})
</script>

<template>
  <div class="px-3 pt-4 pb-6">
    <!-- 月份开关压在票的外面 —— 它是「换一张票」，不是票上的内容。
         放进票里会让抬头多出一行控制件，而小票上不该有按钮。 -->
    <div class="mb-3 flex items-center justify-between px-2">
      <span class="machine">{{ isCurrentMonth ? '本月' : '历史' }}</span>
      <MonthSwitcher v-model="month" />
    </div>

    <ReceiptPaper :key="month">
      <ReceiptHead title="拾贝记账" :subtitle="subtitle" :code="code" />

      <div class="mt-4">
        <ReceiptRule variant="perf" />
      </div>

      <!-- 加载中：用与真实版面同形的骨架，加载完成后整页不会跳动 -->
      <template v-if="loadingCurrent">
        <div class="space-y-2 py-4" aria-busy="true">
          <div class="flex justify-between gap-3">
            <Skeleton class="h-4 w-10" />
            <Skeleton class="h-4 w-24" />
          </div>
          <div class="flex justify-between gap-3">
            <Skeleton class="h-4 w-10" />
            <Skeleton class="h-4 w-28" />
          </div>
        </div>
        <ReceiptRule variant="double" />
        <div class="py-3">
          <Skeleton class="h-7 w-full" />
        </div>
        <span class="sr-only">正在打印这张账单</span>
      </template>

      <div v-else-if="page.error.value" class="py-5">
        <p class="text-[0.8125rem] leading-relaxed text-ink">{{ page.error.value }}</p>
        <Button variant="outline" size="sm" class="mt-3" @click="reload">重新载入</Button>
      </div>

      <template v-else-if="totals">
        <!-- 支出为负、收入为正：两行加起来正好是下面的结余 -->
        <div class="py-3">
          <div class="flex items-baseline justify-between gap-3">
            <span class="text-[0.9375rem]">支出</span>
            <span class="num text-[0.9375rem]">{{ signedYuan(totals.expenseCents, '\u2212') }}</span>
          </div>
          <div class="mt-2 flex items-baseline justify-between gap-3">
            <span class="text-[0.9375rem]">收入</span>
            <span class="num text-[0.9375rem] font-medium">
              {{ signedYuan(totals.incomeCents, '+') }}
            </span>
          </div>
        </div>

        <ReceiptRule variant="double" />

        <div class="pt-3">
          <ReceiptTotal
            label="结余"
            :amount-cents="totals.balanceCents"
            :sign="totals.balanceCents < 0 ? 'expense' : 'none'"
            variant="reverse"
          />
        </div>

        <div class="pt-4">
          <ReceiptRule variant="perf" />
        </div>

        <!-- 最近几笔 -->
        <div class="pt-3">
          <p class="receipt-label text-center">最近几笔</p>
        </div>

        <p v-if="recent.length === 0" class="py-5 text-center text-[0.8125rem] text-ink-faint">
          {{ isCurrentMonth ? '本月还没有记过一笔' : '这个月没有记过一笔' }}
        </p>

        <div v-else class="pt-1">
          <button
            v-for="transaction in recent"
            :key="transaction.id"
            type="button"
            class="block w-full text-left transition-colors active:bg-paper-sunk"
            @click="openTxnSheetForEdit(transaction)"
          >
            <ReceiptLine
              :title="transaction.kind === 'transfer' ? '转账' : (transaction.categoryName ?? '未分类')"
              :account="
                transaction.kind === 'transfer'
                  ? `${transaction.accountName ?? '—'} → ${transaction.toAccountName ?? '—'}`
                  : transaction.accountName
              "
              :note="transaction.note || null"
              :amount-cents="transaction.amountCents"
              :kind="transaction.kind"
            />
          </button>
        </div>

        <BudgetReceipt :month="month" :code="receiptCode(month)" />

        <div
          v-if="ledger.netWorthCents !== 0"
          class="flex items-baseline justify-between pt-3"
        >
          <span class="machine">全部账户净资产</span>
          <span class="num text-[0.8125rem] text-ink-soft">
            {{ formatYuanWithSymbol(ledger.netWorthCents) }}
          </span>
        </div>
      </template>

      <div class="pt-4">
        <ReceiptFoot :code="receiptCode(month)" :lines="footLines" />
      </div>
    </ReceiptPaper>
  </div>
</template>
