<script setup lang="ts">
/**
 * 票面上的分隔线。三种，各自有明确的含义，不通用：
 *
 *   perf   齿孔虚线 —— 分段。小票上那种「此处撕开」的点断线。
 *   solid  细实线 —— 次级分组，比齿孔更轻。
 *   double 双线 ═══ —— **结算**。它上面是明细，下面是合计。
 *
 * 之所以不做成一个带 variant 的通用 hr：这三条线在小票上承担的是不同的
 * 印刷职责，混用会让「双线下面一定是合计」这个读法失效。
 * 而那条读法正是这张票能被读懂的原因。
 */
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
