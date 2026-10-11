<script setup lang="ts">
/**
 * 账簿结算块。
 *
 * 账簿里合计处会画一粗一细两条线，表示「这一栏已经结清」——这就是那个结构的实现。
 * 三条数字上下叠放、右对齐在同一列，能竖着读成一式算术：
 * 收入 − 支出 = 结余。这不是排版偏好，是这套设计存在的理由。
 */
import { computed } from 'vue'
import { AMOUNT_PLACEHOLDER, formatYuan } from '@/lib/money'

const props = defineProps<{
  /** 支出合计，整数分（正数表示支出额） */
  expenseCents: number | null
  /** 收入合计，整数分 */
  incomeCents: number | null
  /** 结余，整数分。null 表示尚无数据 */
  balanceCents: number | null
}>()

const expenseText = computed(() =>
  props.expenseCents === null ? AMOUNT_PLACEHOLDER : formatYuan(props.expenseCents),
)
const incomeText = computed(() =>
  props.incomeCents === null ? AMOUNT_PLACEHOLDER : formatYuan(props.incomeCents),
)
const balanceText = computed(() => {
  if (props.balanceCents === null) return AMOUNT_PLACEHOLDER
  const text = formatYuan(props.balanceCents)
  return props.balanceCents < 0 ? `\u2212${text}` : text
})

// 空值一律用淡墨，与该行「有语义的颜色」无关。
// 否则收入那一行的破折号会是青蓝色 —— 一个带颜色的占位符会被读成「这里有个值」。
const expenseClass = computed(() =>
  props.expenseCents === null ? 'text-ink-faint' : 'text-ink',
)
const incomeClass = computed(() =>
  props.incomeCents === null ? 'text-ink-faint' : 'text-primary',
)

// 在脚本里算好类名，而不是写进模板的三元链：
// 模板里的类型收窄到不了 computed 的内部，写在那里必然要加非空断言。
const balanceClass = computed(() => {
  if (props.balanceCents === null) return 'text-ink-faint'
  return props.balanceCents < 0 ? 'text-danger' : 'text-ink'
})
</script>

<template>
  <section class="page-x pt-4" aria-label="本期结算">
    <dl class="space-y-2.5">
      <div class="flex items-baseline justify-between gap-4">
        <dt class="text-[0.9375rem] text-ink-soft">支出</dt>
        <dd class="num text-[0.9375rem]" :class="expenseClass">{{ expenseText }}</dd>
      </div>
      <div class="flex items-baseline justify-between gap-4">
        <dt class="text-[0.9375rem] text-ink-soft">收入</dt>
        <dd class="num text-[0.9375rem]" :class="incomeClass">{{ incomeText }}</dd>
      </div>
    </dl>

    <div class="rule-settle mt-3.5"></div>

    <div class="flex items-baseline justify-between gap-4 pt-3">
      <span class="font-serif text-[0.9375rem] font-semibold text-ink">结余</span>
      <span
        class="num text-[1.375rem] leading-none font-medium"
        :class="balanceClass"
      >
        {{ balanceText }}
      </span>
    </div>
  </section>
</template>
