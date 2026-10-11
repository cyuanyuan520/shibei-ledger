<script setup lang="ts">
/**
 * 底部导航。
 *
 * 选中态不用彩色药丸，而是把该格子上沿描成一道墨线 ——
 * 像账本侧边的索引标签。状态用位置表达，不用颜色表达，
 * 于是颜色就可以留给真正有语义的地方（收入、超支）。
 *
 * 中间的「记一笔」是这片导航里唯一的实心块。
 * 它不做成悬浮圆钮（那与本应用「没有圆角、没有阴影」的语言冲突），
 * 而是一枚占满格子的靛墨方块 —— 在纸账簿的类比里，它是盖上去的一方印，
 * 也是整屏唯一值得用重色的地方。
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
  <nav
    class="fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-paper"
    aria-label="主导航"
  >
    <ul class="mx-auto grid max-w-2xl grid-cols-5">
      <li v-for="item in left" :key="item.name">
        <RouterLink
          :to="{ name: item.name }"
          class="flex h-14 flex-col items-center justify-center gap-1.5 border-t-2 border-transparent text-ink-faint transition-colors active:bg-paper-sunk"
          exact-active-class="border-ink text-ink"
        >
          <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
          <span class="text-[0.6875rem] leading-none">{{ item.label }}</span>
        </RouterLink>
      </li>

      <li>
        <button
          type="button"
          class="flex h-14 w-full flex-col items-center justify-center gap-1 bg-primary text-primary-foreground transition-colors active:bg-primary-deep"
          @click="openTxnSheet"
        >
          <Plus :size="20" :stroke-width="2" aria-hidden="true" />
          <span class="text-[0.6875rem] leading-none">记一笔</span>
        </button>
      </li>

      <li v-for="item in right" :key="item.name">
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
