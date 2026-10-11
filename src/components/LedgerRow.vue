<script setup lang="ts">
/**
 * 账簿条目行。
 *
 * 这是整个界面重复次数最多的结构，也是这套设计的主张：
 *   左栏「名称 + 分类·账户」，右栏金额。金额永远等宽、永远右对齐，
 *   于是任意多少行都能竖着读成一列算术。
 *
 * 行与行之间只有一条单横线 —— 没有卡片、没有阴影、没有圆角。
 * 账簿用线分组，不用容器分组。
 */
import { computed } from 'vue'
import { resolveIcon } from '@/lib/icons'
import { formatSignedYuan, formatYuan } from '@/lib/money'

const props = defineProps<{
  /** 摘要：这笔是什么 */
  title: string
  /** 次级信息：账户 · 备注 */
  meta?: string
  /** 金额，单位：整数分。负数表示支出 */
  amountCents: number
  /** 0 除外；用于金额的颜色语义 */
  kind?: 'expense' | 'income' | 'transfer'
  /** 图标名（来自分类）。传空则不占位。 */
  icon?: string | null
}>()

const emit = defineEmits<{ (e: 'click'): void }>()

const kind = computed(() => props.kind ?? (props.amountCents < 0 ? 'expense' : 'income'))

// 支出用墨（最常见的形态不该被染色），收入用靛墨。
// 转账是账户之间的位移，既非收入也非支出，刻意保持中性。
const amountClass = computed(() => (kind.value === 'income' ? 'text-primary' : 'text-ink'))

/**
 * 金额文本。
 *
 * 转账**不带符号**：它既不是收入也不是支出，一个 `+500.00` 会被读成
 * 「这笔钱进来了」，而它其实只是从储蓄卡挪到了支付宝。
 *
 * 更重要的是它会让这一列重新变得不能验算：日计里刻意不含转账，
 * 所以带加号的转账行是「上面几行加起来 ≠ 下面这个数」的又一个来源 ——
 * 而这正是当初给日计补减号想消除的东西。
 */
const amountText = computed(() =>
  kind.value === 'transfer' ? formatYuan(props.amountCents) : formatSignedYuan(props.amountCents),
)

/**
 * 转账行左侧不显示分类图标 —— 转账没有分类。
 * 但空白会让那一列塌掉，导致不同行的文字起始位置参差，
 * 所以这里用固定宽度的占位保证所有行的标题从同一条竖线开始。
 */
const icon = computed(() => (props.icon ? resolveIcon(props.icon) : null))
</script>

<template>
  <component
    is="button"
    type="button"
    class="flex w-full items-start gap-2.5 px-5 py-2.5 text-left transition-colors active:bg-paper-sunk"
    @click="emit('click')"
  >
    <span class="mt-[3px] flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
      <component
        :is="icon"
        v-if="icon"
        :size="16"
        :stroke-width="1.6"
        class="text-ink-faint"
      />
    </span>

    <span class="min-w-0 flex-1">
      <span class="block truncate text-[0.9375rem] text-ink">{{ title }}</span>
      <!-- 第二行只有真的有内容时才占位：空的一行会把行高撑大，
           而大多数流水没有备注。 -->
      <span v-if="meta" class="mt-0.5 block truncate text-[0.75rem] text-ink-faint">
        {{ meta }}
      </span>
    </span>

    <span class="num shrink-0 text-[0.9375rem]" :class="amountClass">
      {{ amountText }}
    </span>
  </component>
</template>
