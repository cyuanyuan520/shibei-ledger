<script setup lang="ts">
/**
 * 金额数字键盘。
 *
 * 用自绘键盘而不是唤起系统数字键盘，理由不是「看起来更专业」：
 *
 *   1. 记账时输入的是一个**金额**，不是一个数字串。系统键盘允许
 *      两个小数点、允许负号出现在中间、允许粘贴任意文本，
 *      这些都要在 onChange 里再修一遍，而修的过程会让光标跳。
 *   2. 系统键盘会占掉屏幕下半部分，把分类和账户选择挤到看不见的地方，
 *      用户刚填完的上下文就丢了。
 *   3. 记账的最高频操作是「小数部分基本是 .00 或 .5」，自绘键盘可以把
 *      这些路径缩短到一次点击。
 *
 * 键盘布局照抄会计计算器的肌肉记忆：数字在左，操作键在右。
 * 每个键 54px 高，超过 iOS 44pt 的最小点按尺寸。
 */
import { Delete } from '@lucide/vue'
import { onBeforeUnmount, ref } from 'vue'

const emit = defineEmits<{
  (e: 'input', value: string): void
}>()

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0'] as const

/**
 * 长按退格 = 清空。
 *
 * 只在 pointerdown 起算 500ms，并且 pointerup / pointercancel 都要清掉定时器 ——
 * 手机上手指划过键盘时 pointerup 不一定落在同一个元素上，
 * 漏掉 pointercancel 会留下一个已经不该存在的定时器。
 */
const HOLD_MS = 500
let holdTimer: ReturnType<typeof setTimeout> | null = null
let held = false
const clearing = ref(false)

function cancelHold(): void {
  if (holdTimer !== null) {
    clearTimeout(holdTimer)
    holdTimer = null
  }
  clearing.value = false
}

function startHold(): void {
  held = false
  clearing.value = false
  holdTimer = setTimeout(() => {
    held = true
    clearing.value = true
    navigator.vibrate?.(18)
    emit('input', '__clear__')
    holdTimer = null
  }, HOLD_MS)
}

function onBackspace(): void {
  // 长按已经清空了，抬手时不要再删一位
  if (held) {
    held = false
    cancelHold()
    return
  }
  cancelHold()
  emit('input', '__backspace__')
}

/**
 * 退格键用 `@click` 而不是 `@pointerup` 来触发删除。
 *
 * `pointerup` 只有鼠标与触摸会触发 —— 键盘用户 Tab 到它、按 Enter 或空格
 * 什么都不会发生（WCAG 2.1.1）。而 `<button>` 对 Enter / 空格都会原生派发 click，
 * 所以改用 click 就自动両边都覆盖了。
 *
 * 长按清空仍靠 pointer 事件：键盘上没有「长按」这个概念，也不需要。
 * 两种情况由 `held` 区分 —— 长按已经清空过之后，抬手时那一次 click
 * 不应该再删一位。
 */

onBeforeUnmount(cancelHold)
</script>

<template>
  <div class="grid grid-cols-3 border-t border-rule">
    <!--
      键与键之间用账簿的单横线分隔：账簿用线分组，不用色块分组。
      这里刻意不给按键做圆角、阴影或按下缩放 —— 一块纸上按下去的动作，
      用底色变化表达就够了。
    -->
    <button
      v-for="(key, index) in KEYS"
      :key="key"
      type="button"
      class="h-[54px] select-none border-rule-soft text-[1.375rem] text-ink transition-colors active:bg-paper-sunk"
      :class="[
        // 竖线：每行除末列外都画；横线：除首行外都画
        index % 3 !== 2 ? 'border-r' : '',
        index >= 3 ? 'border-t' : '',
      ]"
      @click="emit('input', key)"
    >
      <span class="num">{{ key }}</span>
    </button>

    <!--
      退格键。长按清空 —— 这是记账里最需要的一个快捷动作，
      而它没有界面位置可以放（我不想为它在键盘上再开一格）。
      清空过程中键位本身给出反馈，用户才知道长按起了作用。
    -->
    <button
      type="button"
      class="flex h-[54px] select-none items-center justify-center border-t border-rule-soft text-ink transition-colors active:bg-paper-sunk"
      :class="clearing ? 'bg-paper-sunk text-danger' : ''"
      :aria-label="clearing ? '正在清空' : '退格，长按清空'"
      @pointerdown="startHold"
      @click="onBackspace"
      @pointerleave="cancelHold"
      @pointercancel="cancelHold"
      @contextmenu.prevent
    >
      <Delete :size="20" :stroke-width="1.75" aria-hidden="true" />
    </button>
  </div>
</template>
