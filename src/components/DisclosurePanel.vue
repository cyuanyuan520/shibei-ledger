<script setup lang="ts">
/** 保留展开内容以连续过渡尺寸，收起时禁用焦点与辅助技术访问。 */
defineProps<{ open: boolean }>()
</script>

<template>
  <div class="disclosure-panel" :data-open="open" :aria-hidden="!open" :inert="!open">
    <div class="disclosure-clip">
      <div class="disclosure-content">
        <slot />
      </div>
    </div>
  </div>
</template>
