<script setup lang="ts">
/** 贝壳形应用标记。 */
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
