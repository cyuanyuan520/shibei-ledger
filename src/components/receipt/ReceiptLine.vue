<script setup lang="ts">
/**
 * 小票上的一条明细。
 *
 * 形制：
 *   午餐                                    32.00     ← 品名在左，金额在右
 *   微信钱包                和同事一起吃                ← 次级信息（账户 + 备注）
 *
 * 金额右对齐、等宽、用 U+2212 减号 —— 这三件事一起构成本设计的主张：
 * 任意多少行都能竖着读成一列算术。
 *
 * ── 两个刻意的取舍 ──
 *
 * 1. **没有图标。** 小票上没有图标，那是收据打印机做不到的事，
 *    而不是一种风格选择。分类靠文字识别，而文字本来就是小票唯一的表达手段。
 *    图标仍然留在分类选择器与设置页 —— 那里是在**挑选**，网格里的图标
 *    确实帮得上忙；这里是**记录**，只需要读。
 *
 * 2. **次级信息分成左右两栏，而不是用 `·` 串起来。**
 *    账户在左、备注右对齐。串成一行的写法（「微信钱包 · 同事聚餐」）
 *    读起来像一个短语，而它们其实是两件不同的事；
 *    分栏还顺手用上了金额那一列的右边界。
 *
 * 转账没有分类，标题就直接是「转账」，次级信息是「转出 → 转入」。
 */
import { computed } from 'vue'
import { formatYuan } from '@/lib/money'
import type { TransactionKind } from '@shared/domain'

const props = defineProps<{
  /** 品名（分类名，或「转账」） */
  title: string
  /** 次级信息左栏：账户 */
  account?: string | null
  /** 次级信息右栏：备注 */
  note?: string | null
  /**
   * 金额，整数分。
   *
   * ★ 传**无符号的额度**即可 —— 正负由 `kind` 决定，见下方 amountText。
   * 不要在外面先把支出取负再传进来。
   */
  amountCents: number
  kind: TransactionKind
}>()

/**
 * 金额文本。
 *
 * ★ 符号由 `kind` 推导，不由传入的值推导 —— 这一点是刻意的，
 * 因为它刚刚以最贵的代价证明过：
 *
 * 从前的写法是「调用方把支出取负再传进来」（`:amount-cents="kind === 'expense' ? -amt : amt"`），
 * 而换小票版面的那次改写里，两个调用点都忘了取负。结果是整张小票
 * 把三笔支出全部显示成 `+32.00` `+18.00` `+11.50`，下面日计却是 `−61.50` ——
 * **「上面几行加起来等于下面这个数」当场失效**，而页面看起来毫无异样。
 *
 * 符号是 `(kind, 额度)` 的函数，而这个组件本来就知道 kind。
 * 让它自己算，调用点就不可能错。
 *
 * 转账则**不带符号**：它既不是收入也不是支出，一个 `+500.00` 会被读成
 * 「这笔钱进来了」，而它其实只是从储蓄卡挪到了支付宝。日计里也刻意不含转账。
 */
const amountText = computed(() => {
  const magnitude = formatYuan(Math.abs(props.amountCents))
  if (props.kind === 'transfer') return magnitude
  return props.kind === 'expense' ? `\u2212${magnitude}` : `+${magnitude}`
})

/** 收入比支出重一档。颜色被纯黑白禁掉了，区分只能靠字重 —— 而字重本来就够。 */
const amountClass = computed(() => (props.kind === 'income' ? 'font-medium' : ''))
</script>

<template>
  <div class="py-1.5">
    <div class="flex items-baseline gap-3">
      <span class="min-w-0 flex-1 truncate text-[0.9375rem] leading-snug">{{ title }}</span>
      <span class="num shrink-0 text-[0.9375rem] leading-snug" :class="amountClass">
        {{ amountText }}
      </span>
    </div>

    <div
      v-if="account || note"
      class="mt-0.5 flex items-baseline gap-3 text-[0.6875rem] leading-snug text-ink-faint"
    >
      <span class="min-w-0 shrink truncate">{{ account }}</span>
      <span v-if="note" class="ml-auto min-w-0 max-w-[60%] shrink-0 truncate text-right">{{ note }}</span>
    </div>
  </div>
</template>
