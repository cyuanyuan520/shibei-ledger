<script setup lang="ts">
/**
 * 一张小票。
 *
 * 结构是两层：
 *   .receipt-paper  纸本身（底色 + 撕边 + 投影），绝对定位、没有内容
 *   .receipt-body   内容
 *
 * ── 为什么纸必须独立成一层
 *
 * filter 作用于元素及其整个子树。把 drop-shadow 直接加在容器上时，
 * 票面上每一个字都会各自投一次影 —— 文字边缘发虚，而子像素级的重影
 * 几乎无法归因。影子只应该跟着纸走，所以纸得是一层不装内容的元素。
 *
 * 顺带这也让「投影跟着锯齿走」成立：纸那一层的 alpha 轮廓 = 纸身 + 齿，
 * 而齿之间的缺口是真透明的（见 main.css 的 .tear 说明）。
 *
 * 宽度刻意收窄：真实小票是窄条的，而窄条让「一列数字」更容易被读完。
 * 桌面端也不会拉满 —— 一张 400px 宽的小票居中放在台面上，
 * 比一个横跨 1400px 的表格更像小票。
 *
 * ── tear 的三种取值
 *
 *   both   上下都有齿。票被夹在一叠里（流水页的日票）时用。
 *   top    只有上沿有齿。
 *   bottom 只有下沿有齿。卷头条用这个 ——
 *          它的上沿是一整张纸的干净切边（这卷纸还没被撕），
 *          下沿才是撕开的那一道。
 */
import { computed, onMounted, ref } from 'vue'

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

/**
 * 一叠票要依次吐出来，不是一起冒出来 —— 打印机就是这么工作的。
 *
 * 序号从 DOM 里读，而不是让每个调用方传进来：ReceiptPaper 出现在
 * 七八个地方，加一个必填 prop 只会让每个调用点都多一行。
 *
 * 延迟封顶在 3 档（最多 90ms）。流水页一个月可能有三十张日票，
 * 按序号一路推迟下去，最后一张要等一秒多才出现 —— 那是入场动画，
 * 不是让人等进度条。
 *
 * 动画加在 receipt-body 上，不加在 receipt 上。两条撕边（.tear 的伪
 * 元素）定位在宿主盒子外面 —— bottom: 100% 与 top: 100% —— 而
 * clip-path 会把宿主边框盒之外的一切裁掉，包括齿。纸因此一直可见，
 * 打印出来的是它的内容。
 */
const el = ref<HTMLElement | null>(null)
const delay = ref(0)

onMounted(() => {
  const parent = el.value?.parentElement
  if (!parent || !el.value) return
  const siblings = [...parent.querySelectorAll(':scope > .receipt')]
  delay.value = Math.min(Math.max(siblings.indexOf(el.value), 0), 3) * 30
})
</script>

<template>
  <section ref="el" class="receipt">
    <!-- 纸。对辅助技术隐藏：它是背景，不承载任何信息。 -->
    <div class="receipt-paper" :class="tearClass" aria-hidden="true"></div>

    <div
      class="receipt-body receipt-print"
      :class="flush ? '' : 'px-5 py-4'"
      :style="{ animationDelay: `${delay}ms` }"
    >
      <slot />
    </div>
  </section>
</template>
