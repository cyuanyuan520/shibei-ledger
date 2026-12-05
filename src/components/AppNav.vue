<script setup lang="ts">
/** 底部导航。 */
import { ChartColumn, Plus, Rows3, ScrollText, Settings2 } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { openTxnSheet, useTxnSheet } from '@/composables/useTxnSheet'

const { open } = useTxnSheet()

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
  'text-ink/45 transition-colors active:text-ink',
  'aria-[current=page]:text-ink',
  '[&[aria-current=page]_svg]:stroke-[2.4]',
  '[&[aria-current=page]_span]:font-medium',
].join(' ')
</script>

<template>
  <nav
    class="app-nav fixed inset-x-0 bottom-0 z-40"
    aria-label="主导航"
  >
    <!-- 磨砂玻璃底栏连续覆盖按钮与底部手势区，按钮随安全区下沉。 -->
    <div class="pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <ul class="mx-auto grid max-w-[25rem] grid-cols-5">
        <li v-for="item in left" :key="item.name">
          <RouterLink :to="{ name: item.name }" :class="itemClass">
            <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
            <span class="text-[0.75rem] leading-none">{{ item.label }}</span>
          </RouterLink>
        </li>

        <li>
          <button
            type="button"
            class="nav-action flex h-14 w-full flex-col items-center justify-center gap-1 text-ink transition-colors active:text-ink/70"
            @click="openTxnSheet"
          >
            <span
              class="flex size-[30px] items-center justify-center rounded-full bg-ink text-paper shadow-[0_1px_4px_rgb(10_10_10/0.18)]"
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
