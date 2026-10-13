<script setup lang="ts">
/** 应用布局，内容最大宽度为 400px，记账面板常驻。 */
import { RouterView } from 'vue-router'
import AppNav from '@/components/AppNav.vue'
import StaleHint from '@/components/StaleHint.vue'
import TxnSheet from '@/components/TxnSheet.vue'
</script>

<template>
  <!-- 背景由 body 伪元素绘制，外壳保持透明。 -->
  <div class="min-h-dvh">
    <main class="mx-auto w-full max-w-[25rem] pb-[calc(3.5rem+1.5rem+env(safe-area-inset-bottom))]">
      <RouterView />
    </main>
    <AppNav />
    <StaleHint />

    <!-- 记账面板常驻，切页时保留输入。 -->
    <TxnSheet />
  </div>
</template>
