<script setup lang="ts">
/**
 * 账簿的一天（日结）。
 *
 * 形制直接照搬真账页：
 *   最左是一条**日期栏**（日号 + 星期），右侧是这一天的分录，
 *   一天结束时在右侧画一道**结算双横线**，下面写「日计」。
 *
 * 日期栏不是装饰。把它做成独立一栏之后，整页的左侧就出现了一列日期，
 * 翻页时眼睛可以顺着它扫过去 —— 这是纸账簿用了上百年的组织方式，
 * 也是它比「每条都带一个日期后缀」更好读的原因。
 *
 * 日期栏底色用下沉纸色，是为了让这一列在视觉上退到后面：
 * 它是索引，不是内容。
 */
import { computed } from 'vue'
import LedgerRow from '@/components/LedgerRow.vue'
import { dayOfDateKey, weekdayOfDateKey } from '@/lib/date'
import { formatYuan } from '@/lib/money'
import type { DayGroupDto, TransactionDto } from '@shared/contracts'

const props = defineProps<{ group: DayGroupDto }>()

const emit = defineEmits<{ (e: 'pick', transaction: TransactionDto): void }>()

/**
 * 一天的分录描述。
 *
 * 「账户 · 备注」这个顺序是有意的：账户决定这笔账从哪儿出，是账务信息；
 * 备注是给人看的，两者都缺时就不再显示第二行，而不是显示一个孤零零的分隔点。
 */
function metaOf(transaction: TransactionDto): string {
  const parts: string[] = []

  if (transaction.kind === 'transfer') {
    parts.push(`${transaction.accountName ?? '—'} → ${transaction.toAccountName ?? '—'}`)
  } else if (transaction.accountName) {
    parts.push(transaction.accountName)
  }

  if (transaction.note) parts.push(transaction.note)
  return parts.join(' · ')
}

/**
 * 标题取分类名。
 * 有父级时显示「餐饮 › 午餐」里的子目名即可 —— 行内空间有限，
 * 而左侧图标已经承担了「属于餐饮」这个信息。
 */
function titleOf(transaction: TransactionDto): string {
  if (transaction.kind === 'transfer') return '转账'
  if (transaction.categoryName) return transaction.categoryName
  // 分类为空是允许的（数据库层面），但界面上必须说清楚这不是显示错误
  return '未分类'
}

/**
 * 日计。
 *
 * ★ 必须是 computed，不能写成 `const dayExpense = computed(() => props.group.expenseCents)`。
 *
 * 父组件用 `v-for` + `:key="group.date"` 渲染它，所以**同一天的分组实例是
 * 被复用而不是重建的**。把 props 解构成常量之后，那个常量停在首次渲染的值上，
 * 而界面不会报错、也不会空 —— 它只是安静地显示一个旧数字。
 *
 * 后果是这套设计的全部价值被打破：用户今天先记 ¥50、再记 ¥20，
 * 列表三行加起来 70，日计写 50，而页头的月结算写 70。
 * 同一屏上两个都「看起来对」的数字，而且不会自愈 ——
 * 重新拉数据也不行，只有换月份或换路由（组件被销毁）才恢复。
 */
const dayExpense = computed(() => props.group.expenseCents)
const dayIncome = computed(() => props.group.incomeCents)
</script>

<template>
  <section class="rule-t border-rule">
    <div class="flex">
      <!-- 日期栏 -->
      <div
        class="flex w-12 shrink-0 flex-col items-center gap-0.5 bg-paper-sunk pt-3 pb-2"
      >
        <span class="num text-[1.125rem] leading-none text-ink">{{ dayOfDateKey(group.date) }}</span>
        <span class="text-[0.6875rem] leading-none text-ink-faint">
          {{ weekdayOfDateKey(group.date) }}
        </span>
      </div>

      <!-- 分录 -->
      <div class="min-w-0 flex-1">
        <LedgerRow
          v-for="transaction in group.items"
          :key="transaction.id"
          :title="titleOf(transaction)"
          :meta="metaOf(transaction)"
          :amount-cents="transaction.kind === 'expense' ? -transaction.amountCents : transaction.amountCents"
          :kind="transaction.kind"
          :icon="transaction.categoryIcon"
          clickable
          @click="emit('pick', transaction)"
        />

        <!--
          日计。
          被分页截断的那天**不画**结算线：那是一个不完整的全天合计，
          把它画成「已结清」等于让纸说谎。改成一行说明，让用户知道
          这个数字不是全天的。
        -->
        <template v-if="!group.partial">
          <div class="rule-settle mx-5"></div>
          <div class="flex items-baseline gap-3 px-5 py-2">
            <span class="font-serif text-[0.8125rem] font-semibold text-ink-soft">日计</span>
            <!--
              支出的日计带减号，与它上面那些行的 −32.00 一致。
              不带符号的话，「上面三行加起来」与「下面这个数」在视觉上
              是两件不同写法的事，而这一列的全部价值就是能竖着验算。
            -->
            <span class="num ml-auto text-[0.875rem] text-ink">
              {{ dayExpense > 0 ? `\u2212${formatYuan(dayExpense)}` : formatYuan(0) }}
            </span>
            <span v-if="dayIncome > 0" class="num text-[0.875rem] text-primary">
              {{ `+${formatYuan(dayIncome)}` }}
            </span>
          </div>
        </template>

        <p v-else class="px-5 pt-1 pb-3 text-[0.75rem] text-ink-faint">
          这一天的记录未全部显示，因此不结算日计。
        </p>
      </div>
    </div>
  </section>
</template>
