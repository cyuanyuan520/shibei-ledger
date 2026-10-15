<script setup lang="ts">
/** 应用布局，内容最大宽度为 400px，记账面板常驻。 */
import { ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import AppNav from '@/components/AppNav.vue'
import TxnSheet from '@/components/TxnSheet.vue'
import OfflineStatus from '@/components/OfflineStatus.vue'

const route = useRoute()
const pageOffset = ref(24)
const pages = ['overview', 'ledger', 'stats', 'settings']
watch(() => route.name, (next, previous) => {
  const to = pages.indexOf(String(next))
  const from = pages.indexOf(String(previous))
  pageOffset.value = to >= 0 && from >= 0 && to < from ? -24 : 24
})

function hideLeavingPage(element: Element): void {
  element.setAttribute('inert', '')
  element.setAttribute('aria-hidden', 'true')
}

function restorePage(element: Element): void {
  element.removeAttribute('inert')
  element.removeAttribute('aria-hidden')
}
</script>

<template>
  <!-- 背景由 body 伪元素绘制，外壳保持透明。 -->
  <div class="min-h-dvh pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
    <OfflineStatus />
    <main
      class="route-stage mx-auto w-full max-w-[25rem] pb-[calc(3.5rem+1.5rem+env(safe-area-inset-bottom))]"
      :style="{ '--page-offset': `${pageOffset}px` }"
    >
      <RouterView v-slot="{ Component, route: currentRoute }">
        <Transition name="route-page" @before-leave="hideLeavingPage" @leave-cancelled="restorePage">
          <component :is="Component" :key="currentRoute.name" />
        </Transition>
      </RouterView>
    </main>
    <AppNav />

    <!-- 记账面板常驻，切页时保留输入。 -->
    <TxnSheet />
  </div>
</template>
