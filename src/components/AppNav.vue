<script setup lang="ts">
/**
 * 底部导航。
 *
 * 选中态不用彩色药丸，而是把该格子上沿描成一道墨线 ——
 * 像账本侧边的索引标签。状态用位置表达，不用颜色表达，
 * 于是颜色就可以留给真正有语义的地方（收入、超支）。
 */
import { ChartColumn, Settings2, Rows3, ScrollText } from '@lucide/vue'
import { RouterLink } from 'vue-router'

const items = [
  { name: 'overview', label: '概览', icon: ScrollText },
  { name: 'ledger', label: '流水', icon: Rows3 },
  { name: 'stats', label: '统计', icon: ChartColumn },
  { name: 'settings', label: '设置', icon: Settings2 },
] as const
</script>

<template>
  <nav
    class="fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-paper"
    aria-label="主导航"
  >
    <ul class="mx-auto grid max-w-2xl grid-cols-4">
      <li v-for="item in items" :key="item.name">
        <RouterLink
          :to="{ name: item.name }"
          class="flex h-14 flex-col items-center justify-center gap-1.5 border-t-2 border-transparent text-ink-faint transition-colors active:bg-paper-sunk"
          exact-active-class="border-ink text-ink"
        >
          <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
          <span class="text-[0.6875rem] leading-none">{{ item.label }}</span>
        </RouterLink>
      </li>
    </ul>
    <!-- iPhone 底部横条区域：导航栏背景色必须延伸进去，否则会露出白边 -->
    <div class="h-[env(safe-area-inset-bottom)]"></div>
  </nav>
</template>
