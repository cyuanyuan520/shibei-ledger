<script setup lang="ts">
/** 每日账单。合计须响应分组数据更新，支出与收入分开显示。 */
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
      <template v-if="!group.partial">
        <ReceiptRule variant="double" />
        <div class="pt-3">
          <!-- 一天里既有支出又有收入时两行分开列，因为它们本来就是两笔不同的加总。 -->
          <template v-if="dayIncome > 0 && dayExpense > 0">
            <ReceiptTotal label="当日支出" :amount-cents="dayExpense" sign="expense" />
            <div class="mt-1.5">
              <ReceiptTotal label="当日收入" :amount-cents="dayIncome" sign="income" />
            </div>
          </template>

          <ReceiptTotal v-else-if="dayIncome > 0" label="当日合计" :amount-cents="dayIncome" sign="income" />

          <ReceiptTotal v-else-if="dayExpense > 0" label="当日合计" :amount-cents="dayExpense" sign="expense" />

          <!-- 仅有转账时合计为零，不显示收支符号。 -->
          <template v-else>
            <ReceiptTotal label="当日合计" :amount-cents="0" sign="none" />
            <p class="mt-1.5 text-right text-[0.75rem] leading-snug text-ink-faint">
              本日只有转账，不计入收支
            </p>
          </template>
        </div>
      </template>

      <p v-else class="pt-3 pb-1 text-[0.75rem] leading-relaxed text-ink-faint">
        当天记录未加载完整，暂不显示合计。
      </p>
    </div>

    <div class="h-4"></div>
  </ReceiptPaper>
</template>
