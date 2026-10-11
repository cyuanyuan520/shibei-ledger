<script setup lang="ts">
/**
 * 底部导航 —— 收银机台。
 *
 * ── 为什么它是黑的，而小票是白的 ──
 *
 * 这套设计里只有两种东西：**纸**与**机器**。
 *   纸是白的、方的、上下带撕边、只承载记录，不可交互。
 *   机器是黑的、干净的（没有撕边）、承载所有能改变状态的东西。
 *
 * 底部这条黑带就是机器那一侧。撕边只给纸 —— 给机器加锯齿会把
 * 这个二分毁掉，而那正是整套语言成立的地方。
 *
 * 「记一笔」是黑带里唯一的一块白：整屏对比度最高的地方留给唯一的主操作。
 * 不做悬浮圆钮 —— 圆钮属于另一套语言，而且它遮住的正是刚打完的那张小票的末尾。
 */
import { ChartColumn, Plus, Rows3, ScrollText, Settings2 } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { openTxnSheet } from '@/composables/useTxnSheet'

const left = [
  { name: 'overview', label: '概览', icon: ScrollText },
  { name: 'ledger', label: '流水', icon: Rows3 },
] as const

const right = [
  { name: 'stats', label: '统计', icon: ChartColumn },
  { name: 'settings', label: '设置', icon: Settings2 },
] as const
</script>

<template>
  <nav class="fixed inset-x-0 bottom-0 z-40 bg-ink" aria-label="主导航">
    <ul class="mx-auto grid max-w-[25rem] grid-cols-5">
      <li v-for="item in left" :key="item.name">
        <RouterLink
          :to="{ name: item.name }"
          class="flex h-14 flex-col items-center justify-center gap-1.5 border-t-2 border-transparent text-paper/60 transition-colors active:text-paper"
          exact-active-class="border-paper text-paper"
        >
          <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
          <span class="text-[0.6875rem] leading-none">{{ item.label }}</span>
        </RouterLink>
      </li>

      <li>
        <button
          type="button"
          class="flex h-14 w-full flex-col items-center justify-center gap-1 bg-paper text-ink transition-colors active:bg-rule-soft"
          @click="openTxnSheet"
        >
          <Plus :size="20" :stroke-width="2.25" aria-hidden="true" />
          <span class="text-[0.6875rem] leading-none font-medium">记一笔</span>
        </button>
      </li>

      <li v-for="item in right" :key="item.name">
        <RouterLink
          :to="{ name: item.name }"
          class="flex h-14 flex-col items-center justify-center gap-1.5 border-t-2 border-transparent text-paper/60 transition-colors active:text-paper"
          exact-active-class="border-paper text-paper"
        >
          <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
          <span class="text-[0.6875rem] leading-none">{{ item.label }}</span>
        </RouterLink>
      </li>
    </ul>
    <!-- iPhone 底部横条区域：黑带必须延伸进去，否则会露出台面色 -->
    <div class="h-[env(safe-area-inset-bottom)]"></div>
  </nav>
</template>
