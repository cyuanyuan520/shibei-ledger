<script setup lang="ts">
/**
 * 应用外壳：台面 + 一张张纸 + 底部机台条。
 *
 * 宽度固定在一张小票的宽度（400px），桌面端也居中不拉宽。
 * 这不是「移动端适配」的余数 —— 真实小票是窄条的，而窄条让
 * 「一列数字」更容易被读完。一张 400px 的小票居中放在台面上，
 * 比一个横跨 1400px 的表格更像小票，也更容易把金额那一列读成算术。
 */
import { RouterView } from 'vue-router'
import AppNav from '@/components/AppNav.vue'
import TxnSheet from '@/components/TxnSheet.vue'
</script>

<template>
  <div class="min-h-dvh bg-counter">
    <main class="mx-auto w-full max-w-[25rem] pb-[calc(3.5rem+1.5rem+env(safe-area-inset-bottom))]">
      <RouterView />
    </main>
    <AppNav />

    <!-- 记一笔面板常驻在外壳里而不是各页面里：
         做成每页各挂一个的话，从概览跳到流水时面板会被卸载重建，
         用户正在输入到一半的金额就没了。 -->
    <TxnSheet />
  </div>
</template>
