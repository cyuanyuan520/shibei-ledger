<script setup lang="ts">
/**
 * 合计行。
 *
 * 两种写法，用途不同，不能互换：
 *
 *   bold     日计、小计。等宽加粗，字号大一号。上面压一条结算双线。
 *   reverse  结余、应付总数。**反白块**（黑底白字）。
 *
 * 反白不是花招 —— 收据打印机就是用反白表达「这一行最重要」的，
 * 因为在只有黑白两色的机器上，反白是唯一能做到的强对比。
 * 整个应用里只有一处用它（概览的结余），用第二次就不再是重点了。
 *
 * 金额用 Math.abs 之外还要自己拼符号：支出前面是 U+2212 减号，
 * 而不是 ASCII 连字符 —— 等宽列里两者的字形宽度不同，
 * 混用会让小数点对不齐，而那正是这一列存在的全部意义。
 */
import { computed } from 'vue'
import { formatYuan } from '@/lib/money'

const props = withDefaults(
  defineProps<{
    label: string
    amountCents: number
    /** 收入侧的正数用 +；支出侧用 −；不带符号则只显示数字 */
    sign?: 'expense' | 'income' | 'none'
    variant?: 'bold' | 'reverse'
  }>(),
  { sign: 'expense', variant: 'bold' },
)

const signChar = computed(() => {
  if (props.sign === 'none') return ''
  return props.sign === 'expense' ? '\u2212' : '+'
})

const text = computed(() => `${signChar.value}${formatYuan(props.amountCents)}`)
</script>

<template>
  <!-- 反白块：黑底白字，一眼就是「这一行是总数」 -->
  <div
    v-if="variant === 'reverse'"
    class="-mx-1 flex items-baseline justify-between gap-3 bg-ink px-2 py-2 text-paper"
  >
    <span class="text-[0.8125rem] leading-none font-medium tracking-wide">{{ label }}</span>
    <span class="num text-[1.375rem] leading-none font-medium" data-slot="day-total">{{ text }}</span>
  </div>

  <!-- 普通合计：等宽加粗，压在结算双线下面 -->
  <div v-else class="flex items-baseline justify-between gap-3 pt-2">
    <span class="text-[0.8125rem] leading-none font-medium text-ink-soft">{{ label }}</span>
    <span class="num text-[1.0625rem] leading-none font-medium" data-slot="day-total">{{ text }}</span>
  </div>
</template>
