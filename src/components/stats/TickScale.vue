<script setup lang="ts">
/** 分格刻度条：等宽小格表示进度，比连续细线更像仪表。 */
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  /** 0–1 */
  value: number
  /** 分格数量 */
  segments?: number
  /** 无障碍说明 */
  label?: string
}>(), { segments: 20, label: '' })

const lit = computed(() => Math.round(Math.max(0, Math.min(1, props.value)) * props.segments))
</script>

<template>
  <div class="flex gap-[2px]" role="img" :aria-label="label || undefined">
    <span
      v-for="index in segments"
      :key="index"
      class="h-2 flex-1"
      :class="index <= lit ? 'bg-ink' : 'bg-rule-soft'"
    />
  </div>
</template>
