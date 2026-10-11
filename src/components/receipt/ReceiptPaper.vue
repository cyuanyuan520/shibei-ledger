<script setup lang="ts">
/**
 * 一张小票。
 *
 * 纸、方角、锯齿撕边。票与票之间露出台面色，
 * 于是每张票都读成「一张独立的纸」——这正是「每日的支出是一张独立的小票」
 * 这个要求落到纸面上的样子。
 *
 * 宽度刻意收窄：真实小票是窄条的，而窄条让「一列数字」更容易被读完。
 * 桌面端也不会拉满 —— 一张 400px 宽的小票居中放在台面上，
 * 比一个横跨 1400px 的表格更像小票。
 *
 * ── tear 的三种取值 ──
 *
 *   both   上下都有齿。票被夹在一叠里（流水页的日票）时用。
 *   top    只有上沿有齿。比如贴在别的东西下面。
 *   bottom 只有下沿有齿。**卷头条**用这个 ——
 *          它的上沿是一整张纸的干净切边（这卷纸还没被撕），
 *          下沿才是撕开的那一道。
 */
withDefaults(
  defineProps<{
    tear?: 'both' | 'top' | 'bottom' | 'none'
    /** 去掉左右内边距，由内容自己控制（列表类内容用得上） */
    flush?: boolean
  }>(),
  { tear: 'both', flush: false },
)
</script>

<template>
  <section
    class="receipt"
    :class="{
      tear: tear === 'both',
      'tear-t': tear === 'top',
      'tear-b': tear === 'bottom',
    }"
  >
    <div :class="flush ? '' : 'px-5 py-4'">
      <slot />
    </div>
  </section>
</template>
