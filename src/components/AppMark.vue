<script setup lang="ts">
/**
 * 贝 —— 应用标记。
 * 既是贝壳，也是古代贝币；账、财、货、购 皆从「贝」。
 * 线条语言与账簿一致：直角、等宽笔画、没有圆角。
 */
withDefaults(defineProps<{ size?: number }>(), { size: 32 })
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
    class="shrink-0"
  >
    <g stroke="currentColor" stroke-width="2" stroke-linecap="butt">
      <path d="M7 19V5h18v14" />
      <path d="M12 10h8" />
      <path d="M12 14h8" />
      <path d="M16 19l-5 8" />
      <path d="M16 19l5 8" />
    </g>
  </svg>
</template>
