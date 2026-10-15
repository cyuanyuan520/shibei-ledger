<script setup lang="ts">
/** 底部导航。 */
import { ChartColumn, Plus, Rows3, ScrollText, Settings2 } from '@lucide/vue'
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { openTxnSheet, useTxnSheet } from '@/composables/useTxnSheet'

const route = useRoute()
const { open } = useTxnSheet()
const positions: Record<string, number> = { overview: 0, ledger: 1, stats: 3, settings: 4 }
const activeIndex = computed(() => positions[String(route.name)] ?? 0)

const left = [
  { name: 'overview', label: '概览', icon: ScrollText },
  { name: 'ledger', label: '流水', icon: Rows3 },
] as const

const right = [
  { name: 'stats', label: '统计', icon: ChartColumn },
  { name: 'settings', label: '设置', icon: Settings2 },
] as const

/** 当前页使用 aria-current 属性样式，避免同属性工具类受输出顺序影响。 */
const itemClass = [
  'nav-action',
  'flex h-14 flex-col items-center justify-center gap-1.5',
  'text-paper/55 transition-colors active:text-paper',
  'aria-[current=page]:text-paper',
  '[&[aria-current=page]_svg]:stroke-[2.4]',
  '[&[aria-current=page]_span]:font-medium',
].join(' ')
</script>

<template>
  <nav
    class="app-nav fixed inset-x-0 bottom-0 z-40 bg-ink"
    aria-label="主导航"
  >
    <!-- 导航和手势区共用黑色背景，按钮随安全区下沉。 -->
    <div class="bg-ink pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <ul class="relative mx-auto grid max-w-[25rem] grid-cols-5">
        <li class="nav-indicator" :style="{ transform: `translateX(${activeIndex * 100}%)` }" aria-hidden="true"><span /></li>
        <li v-for="item in left" :key="item.name">
          <RouterLink :to="{ name: item.name }" :class="itemClass">
            <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
            <span class="text-[0.75rem] leading-none">{{ item.label }}</span>
          </RouterLink>
        </li>

        <li>
          <button
            type="button"
            class="nav-action flex h-14 w-full flex-col items-center justify-center gap-1 text-paper transition-colors active:text-paper/70"
            @click="openTxnSheet"
          >
            <span
              class="flex size-[30px] items-center justify-center rounded-full border-[1.5px] border-paper"
              :class="{ 'nav-compose-open': open }"
            >
              <Plus :size="17" :stroke-width="2.25" aria-hidden="true" />
            </span>
            <span class="text-[0.75rem] leading-none">记一笔</span>
          </button>
        </li>

        <li v-for="item in right" :key="item.name">
          <RouterLink :to="{ name: item.name }" :class="itemClass">
            <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
            <span class="text-[0.75rem] leading-none">{{ item.label }}</span>
          </RouterLink>
        </li>
      </ul>
    </div>
  </nav>
</template>
