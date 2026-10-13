<script setup lang="ts">
/** 汇总资源的缓存更新状态，固定显示在底部导航上方。 */
import { computed } from 'vue'
import { staleCount } from '@/composables/useResource'

const visible = computed(() => staleCount.value > 0)
</script>

<template>
  <!-- z-30：在内容之上、在底部导航（z-40）之下 -->
  <div
    v-if="visible"
    data-testid="stale-hint"
    class="pointer-events-none fixed inset-x-0 z-30 flex justify-start pl-4"
    style="bottom: calc(3.5rem + env(safe-area-inset-bottom))"
    role="status"
    aria-live="polite"
  >
    <p
      class="bg-ink/85 px-2 pb-1 pt-0.5 font-mono text-[12px] leading-none tracking-[0.1em] text-paper"
    >
      正在更新
    </p>
  </div>
</template>
