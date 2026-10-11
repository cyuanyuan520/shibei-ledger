<script setup lang="ts">
/**
 * 账簿外壳：一页纸 + 底部导航。
 *
 * 桌面端把内容收在 42rem 内 —— 一本账簿就是一页纸的宽度，
 * 拉满整个显示器会让这套设计失去意义。
 */
import { RouterView } from 'vue-router'
import AppNav from '@/components/AppNav.vue'
import TxnSheet from '@/components/TxnSheet.vue'
</script>

<template>
  <div class="min-h-dvh bg-paper">
    <main class="mx-auto w-full max-w-2xl pb-[calc(3.5rem+1rem+env(safe-area-inset-bottom))]">
      <RouterView />
    </main>
    <AppNav />

    <!-- 记一笔面板常驻在外壳里而不是各页面里：
         做成每页各挂一个的话，从概览跳到流水时面板会被卸载重建，
         用户正在输入到一半的金额就没了。 -->
    <TxnSheet />
  </div>
</template>
