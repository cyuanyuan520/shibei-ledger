<script setup lang="ts">
/** 合计行。加粗用于小计，黑底白字仅用于结余；金额符号由 sign 决定。 */
import { computed } from 'vue'
import { formatYuan } from '@/lib/money'
import { vAmountChange } from '@/lib/motion'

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
    <span v-amount-change="text" class="num text-[1.375rem] leading-none font-medium" data-slot="day-total">{{ text }}</span>
  </div>

  <!-- 普通合计：等宽加粗，压在结算双线下面 -->
  <div v-else class="flex items-baseline justify-between gap-3 pt-2">
    <span class="text-[0.8125rem] leading-none font-medium text-ink-soft">{{ label }}</span>
    <span v-amount-change="text" class="num text-[1.0625rem] leading-none font-medium" data-slot="day-total">{{ text }}</span>
  </div>
</template>
