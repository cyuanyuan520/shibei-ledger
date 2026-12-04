<script setup lang="ts">
/** 月份切换控件，月份标题由页面显示。 */
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { shiftMonthKey, toMonthKey } from '@/lib/date'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

function step(delta: number): void {
  emit('update:modelValue', shiftMonthKey(props.modelValue, delta))
}

/** 非本月时显示返回本月入口。 */
const isCurrentMonth = computed(() => props.modelValue === toMonthKey(new Date()))
</script>

<template>
  <div class="flex items-center gap-2">
    <div class="flex items-center overflow-hidden rounded-md border border-ink/25 bg-paper/85 shadow-[0_1px_2px_rgb(10_10_10/0.06)]">
      <button
        type="button"
        class="flex size-8 items-center justify-center text-ink transition-colors hover:bg-paper-sunk/70 focus-visible:[outline-offset:-2px] active:bg-paper-sunk"
        aria-label="上一个月"
        @click="step(-1)"
      >
        <ChevronLeft :size="17" :stroke-width="1.9" aria-hidden="true" />
      </button>

      <span class="h-5 w-px bg-ink/15" aria-hidden="true"></span>

      <button
        type="button"
        class="flex size-8 items-center justify-center text-ink transition-colors hover:bg-paper-sunk/70 focus-visible:[outline-offset:-2px] active:bg-paper-sunk"
        aria-label="下一个月"
        @click="step(1)"
      >
        <ChevronRight :size="17" :stroke-width="1.9" aria-hidden="true" />
      </button>
    </div>

    <button
      v-if="!isCurrentMonth"
      type="button"
      class="px-0.5 text-[0.75rem] text-ink underline decoration-dotted underline-offset-2"
      @click="emit('update:modelValue', toMonthKey(new Date()))"
    >
      本月
    </button>
  </div>
</template>
