<script setup lang="ts">
/** 根据账单编号生成固定条纹，仅用于展示，不支持扫码。 */
import { computed } from 'vue'

const props = withDefaults(defineProps<{ value: string; height?: number }>(), { height: 30 })

/** 使用固定哈希生成条宽，同一编号的显示保持一致。 */
function barsFor(value: string, count = 46): number[] {
  let hash = 2166136261
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 16777619)
  }

  const bars: number[] = []
  for (let i = 0; i < count; i += 1) {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507)
    hash ^= hash >>> 13
    // 1–4 的条宽，避免出现 0（0 宽的条会让两段留白连在一起，读起来像缺了一块）
    bars.push(((hash >>> 11) & 3) + 1)
  }
  return bars
}

const bars = computed(() => barsFor(props.value))
</script>

<template>
  <div class="flex flex-col items-center px-3" aria-hidden="true">
    <div class="flex items-end gap-[2px] opacity-90" :style="{ height: `${height}px` }">
      <span
        v-for="(width, index) in bars"
        :key="index"
        class="h-full bg-ink"
        :style="{ width: `${width}px` }"
      ></span>
    </div>
    <span class="num mt-1.5 text-[0.75rem] tracking-[0.22em] text-ink-faint">{{ value }}</span>
  </div>
</template>
