<script setup lang="ts">
/**
 * 账簿条目行。
 *
 * 这是整个界面重复次数最多的一个结构，也是这套设计的主张：
 *   左栏「名称 + 分类·账户」，右栏金额。金额永远等宽、永远右对齐，
 *   于是任意多少行都能竖着读成一列算术。
 *
 * 行与行之间只有一条单横线 —— 没有卡片、没有阴影、没有圆角。
 * 账簿用线分组，不用容器分组。
 */
import { computed } from 'vue'
import { formatSignedYuan } from '@/lib/money'

const props = defineProps<{
  /** 摘要：这笔是什么 */
  title: string
  /** 次级信息：分类 · 账户 */
  meta?: string
  /** 金额，单位：整数分。负数表示支出 */
  amountCents: number
  /** 0 除外；用于金额的颜色语义 */
  kind?: 'expense' | 'income' | 'transfer'
}>()

const kind = computed(() => props.kind ?? (props.amountCents < 0 ? 'expense' : 'income'))

// 支出用墨（最常见的形态不该被染色），收入用靛墨。
// 转账是账户之间的位移，既非收入也非支出，刻意保持中性。
const amountClass = computed(() => {
  if (kind.value === 'income') return 'text-primary'
  return 'text-ink'
})
</script>

<template>
  <div class="flex items-baseline gap-3 py-2.5">
    <span class="min-w-0 flex-1 truncate text-[0.9375rem] text-ink">{{ title }}</span>
    <span v-if="meta" class="shrink-0 text-xs text-ink-soft">{{ meta }}</span>
    <span class="num shrink-0 text-[0.9375rem]" :class="amountClass">
      {{ formatSignedYuan(amountCents) }}
    </span>
  </div>
</template>
