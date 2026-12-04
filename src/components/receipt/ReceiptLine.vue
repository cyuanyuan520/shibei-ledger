<script setup lang="ts">
/** 账目明细。金额右对齐，账户与备注在左侧说明行显示。 */
import { computed } from 'vue'
import { formatYuan } from '@/lib/money'
import type { TransactionKind } from '@shared/domain'

const props = defineProps<{
  /** 品名（分类名，或「转账」） */
  title: string
  /** 次级信息：账户。转账时是「转出 → 转入」。 */
  account?: string | null
  /** 次级信息：备注 */
  note?: string | null
  /** 无符号金额，单位为整数分，显示符号由 kind 决定。 */
  amountCents: number
  kind: TransactionKind
}>()

/** 支出显示减号，收入显示加号，转账不带符号且不计入收支合计。 */
const amountText = computed(() => {
  const magnitude = formatYuan(Math.abs(props.amountCents))
  if (props.kind === 'transfer') return magnitude
  return props.kind === 'expense' ? `\u2212${magnitude}` : `+${magnitude}`
})

/** 说明行：账户在前，备注在后。两者都没有时整行不渲染。 */
const detail = computed(() => {
  const parts: string[] = []
  if (props.account) parts.push(props.account)
  if (props.note) parts.push(props.note)
  return parts.join(' · ')
})
</script>

<template>
  <div class="py-1.5">
    <div class="flex items-baseline gap-1.5">
      <span class="min-w-0 truncate text-[0.9375rem] leading-snug">{{ title }}</span>
      <span class="receipt-leader" aria-hidden="true" />
      <span
        class="num shrink-0 text-[0.9375rem] leading-snug"
        :class="kind === 'income' ? 'font-medium' : ''"
      >
        {{ amountText }}
      </span>
    </div>

    <p v-if="detail" class="mt-0.5 truncate text-[0.75rem] leading-snug text-ink-faint">
      {{ detail }}
    </p>
  </div>
</template>
