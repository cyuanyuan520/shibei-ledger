<script setup lang="ts">
import { ChartColumn, Plus, Rows3, ScrollText, Settings2 } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { openTxnSheet } from '@/composables/useTxnSheet'

const actions = [
  { name: 'overview', label: '概览', icon: ScrollText },
  { name: 'ledger', label: '流水', icon: Rows3 },
  { name: 'compose', label: '记一笔', icon: Plus },
  { name: 'stats', label: '统计', icon: ChartColumn },
  { name: 'settings', label: '设置', icon: Settings2 },
] as const
</script>

<template>
  <nav class="app-nav fixed inset-x-0 bottom-0 z-40" aria-label="主导航">
    <ul class="grid grid-cols-5">
      <li v-for="item in actions" :key="item.name">
        <button
          v-if="item.name === 'compose'"
          type="button"
          class="nav-action"
          aria-haspopup="dialog"
          @click="openTxnSheet"
        >
          <Plus :size="18" :stroke-width="2" aria-hidden="true" />
          <span>{{ item.label }}</span>
        </button>

        <RouterLink v-else :to="{ name: item.name }" class="nav-action">
          <component :is="item.icon" :size="18" :stroke-width="1.75" aria-hidden="true" />
          <span>{{ item.label }}</span>
        </RouterLink>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.app-nav {
  max-width: calc(var(--app-width) + env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px));
  margin-inline: auto;
  padding-left: env(safe-area-inset-left, 0px);
  padding-right: env(safe-area-inset-right, 0px);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  border-top: 1px solid var(--rule);
  background-color: var(--paper);
}

.nav-action {
  display: flex;
  width: 100%;
  height: var(--nav-height);
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  color: var(--ink-faint);
  font: 0.75rem / 1 var(--font-mono);
  white-space: nowrap;
}

.nav-action[aria-current=page],
.nav-action:active {
  color: var(--ink);
}

.nav-action[aria-current=page] :deep(svg) {
  stroke-width: 2.25;
}

.nav-action:focus-visible {
  outline-offset: -3px;
}
</style>
