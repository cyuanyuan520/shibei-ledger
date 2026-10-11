<script setup lang="ts">
/**
 * 账簿月份切换。
 *
 * 形制是账簿的页码：‹ 八月 ›。
 * 不做成下拉选择器 —— 记账时最常做的是「往前翻一个月看看」，
 * 一次点击比「打开选择器、找到月份、确认」短得多。
 *
 * 不限制只能在过去：允许往后翻是因为有人的账期是提前记的，
 * 而拦掉它只会让用户不理解为什么按钮没反应。
 */
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { shiftMonthKey, toMonthKey } from '@/lib/date'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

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
      class="flex size-8 items-center justify-center text-ink-faint transition-colors active:bg-paper-sunk"
      aria-label="上一个月"
      @click="step(-1)"
    >
      <ChevronLeft :size="18" :stroke-width="1.75" aria-hidden="true" />
    </button>

    <!--
      中间刻意**不写月份**。
      抬头里的 h1 已经是醒目的「十月」了，这里再写一遍就是同一句话说了两遍，
      而重复的文字会让抬头区域变吵。箭头旁边需要的是「年份」这种
      抬头里没有、但跨年翻页时又需要知道的信息。
    -->
    <button
      v-if="!isCurrentMonth"
      type="button"
      class="px-1.5 text-[0.75rem] text-ink-soft underline decoration-dotted underline-offset-2 transition-colors active:text-ink"
      @click="emit('update:modelValue', toMonthKey(new Date()))"
    >
      本月
    </button>

    <button
      type="button"
      class="flex size-8 items-center justify-center text-ink-faint transition-colors active:bg-paper-sunk"
      aria-label="下一个月"
      @click="step(1)"
    >
      <ChevronRight :size="18" :stroke-width="1.75" aria-hidden="true" />
    </button>
  </div>
</template>
