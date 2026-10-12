<script setup lang="ts">
/**
 * 底部导航。纸在内容区，这里是机器那一侧，所以通体黑色、不带撕边。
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

/**
 * 当前页的样式挂在 aria-current="page" 上，不用 RouterLink 的
 * exact-active-class。
 *
 * 那两种写法加出来的 text-paper / border-paper 与静态的 text-paper/55 /
 * border-transparent 落在同一个属性上，胜负由 Tailwind 的输出顺序决定。
 * 实测 border-transparent 排得更靠后，当前页于是既没有白字也没有白边。
 * 带属性选择器的变体特异性更高，与输出顺序无关。
 *
 * 当前页只让图标与标题变满白、加粗，不动背景，也不加白边：
 * 导航上方紧挨着浅色纸面，白边在那里几乎不可见。
 */
const itemClass = [
  'flex h-14 flex-col items-center justify-center gap-1.5',
  'text-paper/55 transition-colors active:text-paper',
  'aria-[current=page]:text-paper',
  '[&[aria-current=page]_svg]:stroke-[2.4]',
  '[&[aria-current=page]_span]:font-medium',
].join(' ')
</script>

<template>
  <nav class="fixed inset-x-0 bottom-0 z-40 bg-ink" aria-label="主导航">
    <ul class="mx-auto grid max-w-[25rem] grid-cols-5">
      <li v-for="item in left" :key="item.name">
        <RouterLink :to="{ name: item.name }" :class="itemClass">
          <component :is="item.icon" :size="19" :stroke-width="1.75" aria-hidden="true" />
          <span class="text-[0.75rem] leading-none">{{ item.label }}</span>
        </RouterLink>
      </li>

      <!--
        记一笔是唯一的主操作，用一圈描边和加号表示。
        它不做反白块：白色实心块会盖过导航本身，成为整屏最重的元素，
        而这个位置只是入口，内容才是重点。
      -->
      <li>
        <button
          type="button"
          class="flex h-14 w-full flex-col items-center justify-center gap-1 text-paper transition-colors active:text-paper/70"
          @click="openTxnSheet"
        >
          <span
            class="flex size-[30px] items-center justify-center rounded-full border-[1.5px] border-paper"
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
    <!-- iPhone 底部横条区域：黑带必须延伸进去，否则会露出台面色 -->
    <div class="h-[env(safe-area-inset-bottom)]"></div>
  </nav>
</template>
