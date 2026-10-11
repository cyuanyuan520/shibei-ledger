<script setup lang="ts">
/**
 * 一张小票。
 *
 * 结构是**两层**：
 *   .receipt-paper  纸本身（底色 + 撕边 + 投影），绝对定位、没有内容
 *   .receipt-body   内容
 *
 * ── 为什么纸必须独立成一层 ──
 *
 * `filter` 作用于元素**及其整个子树**。把 drop-shadow 直接加在容器上时，
 * 票面上每一个字都会各自投一次影 —— 文字边缘发虚，而子像素级的重影
 * 几乎无法归因。影子只应该跟着纸走，所以纸得是一层不装内容的元素。
 *
 * 顺带这也让「投影跟着锯齿走」成立：纸那一层的 alpha 轮廓 = 纸身 + 齿，
 * 而齿之间的缺口是**真透明**的（见 main.css 的 .tear 说明）。
 *
 * 宽度刻意收窄：真实小票是窄条的，而窄条让「一列数字」更容易被读完。
 * 桌面端也不会拉满 —— 一张 400px 宽的小票居中放在台面上，
 * 比一个横跨 1400px 的表格更像小票。
 *
 * ── tear 的三种取值 ──
 *
 *   both   上下都有齿。票被夹在一叠里（流水页的日票）时用。
 *   top    只有上沿有齿。
 *   bottom 只有下沿有齿。**卷头条**用这个 ——
 *          它的上沿是一整张纸的干净切边（这卷纸还没被撕），
 *          下沿才是撕开的那一道。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    tear?: 'both' | 'top' | 'bottom' | 'none'
    /** 去掉左右内边距，由内容自己控制（列表类内容用得上） */
    flush?: boolean
  }>(),
  { tear: 'both', flush: false },
)

const tearClass = computed(
  () =>
    ({ both: 'tear', top: 'tear-t', bottom: 'tear-b', none: '' })[props.tear],
)
</script>

<template>
  <section class="receipt">
    <!-- 纸。对辅助技术隐藏：它是背景，不承载任何信息。 -->
    <div class="receipt-paper" :class="tearClass" aria-hidden="true"></div>

    <div class="receipt-body" :class="flush ? '' : 'px-5 py-4'">
      <slot />
    </div>
  </section>
</template>
