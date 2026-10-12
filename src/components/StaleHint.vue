<script setup lang="ts">
/**
 * 「正在更新」—— 屏幕上正显示着缓存里的数字，新请求还在路上。
 *
 * 缓存优先的代价是屏幕上的数字可能不是现在的，用户有权知道这一点。
 *
 * `stale` 是每个 `useResource` 各自的，但「屏幕上的数字是不是旧的」
 * 是整页的属性，所以在 useResource 里汇总成一个 `staleCount`，
 * 提示只写这一处。
 *
 * 位置：底部机台条正上方 —— 那里是「机器」的一侧，而这条信息确实是
 * 机器在说话。`position: fixed` 覆盖上去，出现与消失都不推挤任何东西。
 * 靠左而不是居中：居中会落在「记一笔」那个凸起的按钮头顶上。
 */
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
