<script setup lang="ts">
/** 账单分隔线：虚线分段，实线分组，双线分隔明细与合计。 */
withDefaults(defineProps<{ variant?: 'perf' | 'solid' | 'double' }>(), { variant: 'perf' })
</script>

<template>
  <div
    v-if="variant === 'perf'"
    class="perf"
    role="separator"
    aria-hidden="true"
  ></div>
  <div
    v-else-if="variant === 'solid'"
    class="h-px bg-rule-soft"
    role="separator"
    aria-hidden="true"
  ></div>
  <div v-else class="rule-double" role="separator" aria-hidden="true"></div>
</template>
