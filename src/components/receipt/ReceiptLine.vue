<script setup lang="ts">
/**
 * 小票上的一条明细。
 *
 * 形制：
 *   午餐                                     −32.00    ← 品名在左，金额在右
 *   现金 · 猪脚饭                                       ← 说明行，左对齐
 *
 * 金额右对齐、等宽、用 U+2212 减号 —— 这三件事一起构成本设计的主张：
 * 任意多少行都能竖着读成一列算术。
 *
 * ── 说明行为什么必须左对齐 ──
 *
 * 曾经它是「账户靠左、备注靠右」。看起来用满了横向空间，但那个右对齐的备注
 * 正好落在**金额那一列下面**，于是读起来像金额的附注
 *（「−32.00，猪脚饭」），而不是这笔消费的说明。
 *
 * 说明行属于**品名那一侧**，所以整行左对齐、贴着标题走。
 * 账户在前、备注在后：账户几乎每笔都有，固定的词放在固定位置，
 * 一列扫下来不会有参差；备注是可选的，跟在后面。
 *
 * ★ `·` 的职责是**分隔同一行里两个并列的字段**，不是装饰。
 *
 * 它只允许出现在这类位置：
 *   账户 · 备注             （次级信息行）
 *   每周六 · 下次 10月17日 · 已生成 2 笔   （周期规则的机器行）
 *   17 日 · 645.00          （两个并列的数字）
 *
 * 不允许的地方：**把标签与状态连起来**（「现金 · 不计入净资产」）。
 * 那两截不是并列关系，后一个是对前一个的修饰 —— 而「修饰」应该用间距、
 * 字重或换行表达。用标点去表达修饰，读的人会先把它当成第三个字段。
 *
 * ⚠ 早先这条规矩写的是「只出现在这一处」。那种位置性的说法守不住：
 * 下周要加一行机器信息时，没人会记得去数一遍全项目有几处 `·`。
 * 写成语义规则才可以当场判断。
 *
 * ── 关于图标 ──
 *
 * 没有图标。小票上没有图标，那是收据打印机做不到的事。
 * 图标仍留在分类选择器与设置页 —— 那里是在**挑选**，网格里的图标帮得上忙；
 * 这里是**记录**，只需要读。
 */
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
 * 从前的写法是「调用方把支出取负再传进来」，而换小票版面的那次改写里，
 * 两个调用点都忘了取负。结果是整张小票把三笔支出全部显示成
 * `+32.00` `+18.00` `+11.50`，下面日计却是 `−61.50` ——
 * **「上面几行加起来等于下面这个数」当场失效**，而页面看起来毫无异样。
 *
 * 符号是 `(kind, 额度)` 的函数，而这个组件本来就知道 kind。
 * 让它自己算，调用点就不可能错。
 *
 * 转账则**不带符号**：它既不是收入也不是支出，一个 `+500.00` 会被读成
 * 「这笔钱进来了」，而它其实只是从储蓄卡挪到了支付宝。日计里也不含转账。
 */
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
    <div class="flex items-baseline gap-3">
      <span class="min-w-0 flex-1 truncate text-[0.9375rem] leading-snug">{{ title }}</span>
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
