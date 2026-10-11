<script setup lang="ts">
/**
 * 一张小票。
 *
 * 白纸、方角、上下各一道锯齿撕边。票与票之间露出台面色，
 * 于是每张票都读成「一张独立的纸」——这正是「每日的支出是一张独立的小票」
 * 这个要求落到纸面上的样子。
 *
 * 宽度刻意收窄：真实小票是窄条的，而窄条让「一列数字」更容易被读完。
 * 桌面端也不会拉满 —— 一张 360px 宽的小票居中放在台面上，
 * 比一个横跨 1400px 的表格更像小票，也更容易把金额那一列读成算术。
 *
 * 页边距默认左右 5（20px），这是窄条小票的常见留白：
 * 太窄则数字贴边，太宽则小票失去「窄条」这个形。
 */
withDefaults(
  defineProps<{
    /** 关掉撕边（比如一张票紧贴着上一张时不需要重复的边） */
    tear?: boolean
    /** 去掉左右内边距，由内容自己控制（列表类内容用得上） */
    flush?: boolean
  }>(),
  { tear: true, flush: false },
)
</script>

<template>
  <section class="receipt" :class="tear ? 'tear' : ''">
    <div :class="flush ? '' : 'px-5 py-4'">
      <slot />
    </div>
  </section>
</template>
