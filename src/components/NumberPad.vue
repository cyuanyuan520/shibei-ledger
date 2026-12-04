<script setup lang="ts">
/** 金额数字键盘，短按退格删除一位，长按清空。 */
import { Delete } from '@lucide/vue'
import { onBeforeUnmount, ref } from 'vue'

const emit = defineEmits<{
  (e: 'input', value: string): void
}>()

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0'] as const

/** 长按 500ms 清空，抬手或取消时清除定时器。 */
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

/** 删除由 click 触发以支持键盘操作，长按后的 click 不再删除。 */

onBeforeUnmount(cancelHold)
</script>

<template>
  <div class="number-pad touch-pan-x touch-pan-y grid grid-cols-3 border-t border-ink">
    <button
      v-for="(key, index) in KEYS"
      :key="key"
      type="button"
      class="h-[54px] select-none border-rule-soft bg-paper text-[1.375rem] text-ink transition-colors hover:bg-paper-sunk/55 active:bg-paper-sunk"
      :class="[
        // 竖线：每行除末列外都画；横线：除首行外都画
        index % 3 !== 2 ? 'border-r' : '',
        index >= 3 ? 'border-t' : '',
      ]"
      @click="emit('input', key)"
    >
      <span class="num">{{ key }}</span>
    </button>

    <button
      type="button"
      class="flex h-[54px] select-none items-center justify-center border-t border-rule-soft bg-paper-sunk text-ink transition-colors hover:bg-rule-soft/60 active:bg-rule-soft"
      :class="clearing ? 'bg-ink text-paper' : ''"
      :aria-label="clearing ? '正在清空' : '退格，长按清空'"
      @pointerdown="startHold"
      @pointerup="cancelHold"
      @click="onBackspace"
      @pointerleave="cancelHold"
      @pointercancel="cancelHold"
      @contextmenu.prevent
    >
      <Delete :size="20" :stroke-width="1.75" aria-hidden="true" />
    </button>
  </div>
</template>
