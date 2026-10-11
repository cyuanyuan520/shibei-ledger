<script setup lang="ts">
/**
 * 月份翻页。
 *
 * ── 为什么它不再显示月份 ──
 *
 * 原先中间有一个「十月」，而票面上同时也印着这个月份 —— 同一句话说了两遍，
 * 在流水页上更明显：一个 1.75rem 的大「十月」旁边紧挨着一个写着「十月」的切换器。
 *
 * 现在月份**只在票面上出现一次**（那是票据本身的属性），
 * 切换器只负责「换一张」，所以它只剩下箭头和一个「本月」。
 * 控件不重复内容，这是「台面放控件、票面放记录」这条分界的自然结果。
 *
 * 两个箭头合成一个带框的小控件，而不是两个各带边框的按钮：
 * 一对必须连用的按钮画成一个控件，用户一眼就知道它们是一件事。
 */
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { shiftMonthKey, toMonthKey } from '@/lib/date'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

function step(delta: number): void {
  emit('update:modelValue', shiftMonthKey(props.modelValue, delta))
}

/**
 * 回到本月。已经在当月时不显示 ——
 * 一个永远没用的控件比没有这个控件更让人分心。
 */
const isCurrentMonth = computed(() => props.modelValue === toMonthKey(new Date()))
</script>

<template>
  <div class="flex items-center gap-2">
    <div class="flex items-center overflow-hidden rounded-md border border-ink/25 bg-paper/70">
      <button
        type="button"
        class="flex size-8 items-center justify-center text-ink transition-colors active:bg-paper-sunk"
        aria-label="上一个月"
        @click="step(-1)"
      >
        <ChevronLeft :size="17" :stroke-width="1.9" aria-hidden="true" />
      </button>

      <span class="h-5 w-px bg-ink/15" aria-hidden="true"></span>

      <button
        type="button"
        class="flex size-8 items-center justify-center text-ink transition-colors active:bg-paper-sunk"
        aria-label="下一个月"
        @click="step(1)"
      >
        <ChevronRight :size="17" :stroke-width="1.9" aria-hidden="true" />
      </button>
    </div>

    <button
      v-if="!isCurrentMonth"
      type="button"
      class="px-0.5 text-[0.6875rem] text-ink underline decoration-dotted underline-offset-2"
      @click="emit('update:modelValue', toMonthKey(new Date()))"
    >
      本月
    </button>
  </div>
</template>
