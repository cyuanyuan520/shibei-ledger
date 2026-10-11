<script setup lang="ts">
/**
 * 账簿外壳：一页纸 + 底部导航。
 *
 * 桌面端把内容收在 42rem 内 —— 一本账簿就是一页纸的宽度，
 * 拉满整个显示器会让这套设计失去意义。
 */
import { RouterView } from 'vue-router'
import AppNav from '@/components/AppNav.vue'
</script>

<template>
  <div class="min-h-dvh bg-paper">
    <main class="mx-auto w-full max-w-2xl pb-[calc(3.5rem+1rem+env(safe-area-inset-bottom))]">
      <RouterView />
    </main>
    <AppNav />
  </div>
</template>
