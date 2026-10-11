<script setup lang="ts">
/**
 * 月份翻页。
 *
 * 形制是票据的页码：‹ 十月 ›。
 * 不做成下拉选择器 —— 记账时最常做的是「往前翻一个月看看」，
 * 一次点击比「打开选择器、找到月份、确认」短得多。
 *
 * 刻意不限制只能在过去：有人的账期是提前记的，
 * 而拦掉它只会让用户不理解为什么按钮没反应。
 *
 * 控件属于「机器」那一侧，所以它是描边的方框而不是纸上的印刷符号 ——
 * 这也是为什么它可以出现在灰色台面上而不破坏小票的形制。
 */
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { monthKeyLabel, shiftMonthKey, toMonthKey } from '@/lib/date'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

const label = computed(() => monthKeyLabel(props.modelValue))

function step(delta: number): void {
  emit('update:modelValue', shiftMonthKey(props.modelValue, delta))
}

/** 回到本月。已经在当月时按钮不显示，避免一个永远没用的控件占位。 */
const isCurrentMonth = computed(() => props.modelValue === toMonthKey(new Date()))
</script>

<template>
  <div class="flex items-center gap-1">
    <button
      type="button"
      class="flex size-8 items-center justify-center rounded-md border border-ink/20 bg-paper/60 text-ink transition-colors active:bg-paper"
      aria-label="上一个月"
      @click="step(-1)"
    >
      <ChevronLeft :size="17" :stroke-width="1.9" aria-hidden="true" />
    </button>

    <span class="num min-w-[3.25rem] text-center text-[0.8125rem] text-ink-soft">{{ label }}</span>

    <!--
      往后翻时右边多出一个「本月」。翻到三个月前想回来需要点三次，
      而人在看旧账时最常见的下一步就是「回到现在」。
      已经在当月时它不显示 —— 一个永远没用的控件比没有这个控件更让人分心。
    -->
    <button
      v-if="!isCurrentMonth"
      type="button"
      class="rounded-md px-1.5 py-1 text-[0.6875rem] text-ink underline decoration-dotted underline-offset-2"
      @click="emit('update:modelValue', toMonthKey(new Date()))"
    >
      本月
    </button>

    <button
      type="button"
      class="flex size-8 items-center justify-center rounded-md border border-ink/20 bg-paper/60 text-ink transition-colors active:bg-paper"
      aria-label="下一个月"
      @click="step(1)"
    >
      <ChevronRight :size="17" :stroke-width="1.9" aria-hidden="true" />
    </button>
  </div>
</template>
