<script setup lang="ts">
/**
 * 一天的账 —— 一张独立的小票。
 *
 * 这是「每日的支出是一张独立的小票」这个要求的落点。
 * 票头一行（日期 + 星期 + 单号），票身是当天的明细，票尾是日计，
 * 上下各有撕边，票与票之间露出台面色 —— 于是每一张都读成一张被撕下来的纸。
 *
 * ── 日计必须等于上面各行的和 ──
 *
 * 支出一行行都是负的，日计也是负的，加起来正好对上。
 * 这不是排版偏好，是这张票能被读懂的唯一理由。
 *
 * 一个实现上的坑，曾经真的踩过：日计**必须**是 computed，
 * 不能写成 `const dayExpense = props.group.expenseCents`。
 * 父组件用 `v-for` + `:key="group.date"` 渲染它，同一天的分组实例是被复用
 * 而不是重建的 —— props 一旦解构成常量，它就停在首次渲染的值上，
 * 界面不报错、不空白，只是安静地显示一个旧数字。
 */
import { computed } from 'vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptLine from '@/components/receipt/ReceiptLine.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import ReceiptTotal from '@/components/receipt/ReceiptTotal.vue'
import { receiptCode, weekdayOfDateKey } from '@/lib/date'
import type { DayGroupDto, TransactionDto } from '@shared/contracts'

const props = defineProps<{ group: DayGroupDto }>()

const emit = defineEmits<{ (e: 'pick', transaction: TransactionDto): void }>()

/** 票头：10月11日 周三 */
const title = computed(() => {
  const [, month, day] = props.group.date.split('-')
  return `${Number(month)}月${Number(day)}日 周${weekdayOfDateKey(props.group.date)}`
})

/** 单号用「月 + 日」，于是同一张票永远是同一个编号，条码也跟着稳定 */
const code = computed(() => `NO.${receiptCode(props.group.date.slice(0, 7))}`)

const dayExpense = computed(() => props.group.expenseCents)
const dayIncome = computed(() => props.group.incomeCents)
</script>

<template>
  <ReceiptPaper flush>
    <div class="px-5 pt-4">
      <ReceiptHead align="between" :title="title" :code="code" />
    </div>

    <div class="px-5 pt-3">
      <ReceiptRule variant="solid" />
    </div>

    <div class="px-5 py-2">
      <button
        v-for="transaction in group.items"
        :key="transaction.id"
        type="button"
        class="block w-full text-left transition-colors active:bg-paper-sunk"
        @click="emit('pick', transaction)"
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

    <div class="px-5">
      <!--
        被分页截断的那一天**不画**日计：那是一个不完整的全天合计，
        把它画成「已结清」等于让纸说谎 —— 而一张会说谎的小票比一张没打完的小票更糟。
      -->
      <template v-if="!group.partial">
        <ReceiptRule variant="double" />
        <div class="pt-3">
          <!-- 一天里既有支出又有收入时两行分开列，因为它们本来就是两笔不同的加总。 -->
          <template v-if="dayIncome > 0 && dayExpense > 0">
            <ReceiptTotal label="日计支出" :amount-cents="dayExpense" sign="expense" />
            <div class="mt-1.5">
              <ReceiptTotal label="日计收入" :amount-cents="dayIncome" sign="income" />
            </div>
          </template>

          <ReceiptTotal v-else-if="dayIncome > 0" label="日计" :amount-cents="dayIncome" sign="income" />

          <ReceiptTotal v-else-if="dayExpense > 0" label="日计" :amount-cents="dayExpense" sign="expense" />

          <!--
            只有转账的一天。

            这里曾经会显示「日计 −0.00」—— 一天里根本没有支出，
            却打出一个带减号的零。那是版面在说谎，而一张会说谎的
            小票比一张没打完的小票更糟。

            改成不打符号的 0.00，并在下面说清楚为什么是零。
          -->
          <template v-else>
            <ReceiptTotal label="日计" :amount-cents="0" sign="none" />
            <p class="mt-1.5 text-right text-[0.75rem] leading-snug text-ink-faint">
              本日只有转账，不计入收支
            </p>
          </template>
        </div>
      </template>

      <p v-else class="pt-3 pb-1 text-[0.75rem] leading-relaxed text-ink-faint">
        这一天的记录未全部显示，因此不结算日计。
      </p>
    </div>

    <div class="h-4"></div>
  </ReceiptPaper>
</template>
