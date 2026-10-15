<script setup lang="ts">
/** 比例条形图，浅色轨道表示完整尺度，具体数值由文字说明。 */
withDefaults(
  defineProps<{
    /** 0–1 */
    value: number
    /** 条高（px）。统计页用 6，紧凑处用 4。 */
    height?: number
    /** 图表的无障碍说明。 */
    label?: string
  }>(),
  { height: 6, label: '' },
)
</script>

<template>
  <div class="ink-bar" :style="{ height: `${height}px` }">
    <div class="ink-bar__track" />
    <div
      class="ink-bar__fill"
      :style="{ transform: `scaleX(${Math.max(0, Math.min(1, value))})` }"
      role="img"
      :aria-label="label || undefined"
    />
  </div>
</template>

<style scoped>
.ink-bar {
  position: relative;
  width: 100%;
  /* 纸上的墨迹没有圆角 */
  border-radius: 0;
  overflow: hidden;
}

.ink-bar__track {
  position: absolute;
  inset: 0;
  background: var(--rule-soft);
}

.ink-bar__fill {
  position: absolute;
  inset-block: 0;
  left: 0;
  width: 100%;
  transform-origin: left center;
  background: var(--ink);
  transition: transform var(--spring-page, 320ms var(--ease-out));
}
</style>
