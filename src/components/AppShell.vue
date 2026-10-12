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
import StaleHint from '@/components/StaleHint.vue'
import TxnSheet from '@/components/TxnSheet.vue'
</script>

<template>
  <!--
   * 不在这里画台面色。
   *
   * ★ 这一行原本是 `bg-counter`，而它把 `body::before` 上的环境层
   *   完全盖住了 —— 计算样式全部正确（三层渐变、尺寸、层级都对），
   *   但屏幕上一片平灰。只有把截图放大到 4 倍量像素才能发现：
   *   一个不透明的背景会把它下面所有的东西都变成没发生过。
   *
   *   台面色现在是 body 自己的背景色（见 main.css），环境层是它的
   *   ::before。外壳只负责排版，不重画背景。
   -->
  <div class="min-h-dvh">
    <main class="mx-auto w-full max-w-[25rem] pb-[calc(3.5rem+1.5rem+env(safe-area-inset-bottom))]">
      <RouterView />
    </main>
    <AppNav />
    <!--
      挂在这里而不是三个视图里：`stale` 是每个 useResource 各自的，
      而「现在屏幕上的数字是不是旧的」是**整页**的属性。
      各视图各画一条就是三处会漂的实现（本项目已经因为这种结构挨过两次）。
    -->
    <StaleHint />

    <!-- 记一笔面板常驻在外壳里而不是各页面里：
         做成每页各挂一个的话，从概览跳到流水时面板会被卸载重建，
         用户正在输入到一半的金额就没了。 -->
    <TxnSheet />
  </div>
</template>
