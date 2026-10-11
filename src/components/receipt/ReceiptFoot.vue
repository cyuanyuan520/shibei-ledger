<script setup lang="ts">
/**
 * 小票页脚。
 *
 * 真实小票的底部固定是三样东西，顺序也一样：
 *   一条齿孔虚线 → 一句道谢 → 机器信息与条码
 *
 * 道谢不是卖萌。它是小票这种物件的固定组成部分 ——
 * 一张没有「谢谢惠顾」的小票看起来是没打完的。
 *
 * 机器信息行是这个应用真正需要的东西：本月共几笔、什么时候更新的。
 * 放在页脚而不是页面顶部，是因为它属于「这张票是什么时候打出来的」
 * 这一类元信息，而不是内容本身。
 */
import Barcode from '@/components/receipt/Barcode.vue'

withDefaults(
  defineProps<{
    /** 条码承载的编号（同一张票永远得到同一张条码） */
    code: string
    /** 机器信息行 */
    lines?: string[]
    greeting?: string
  }>(),
  { lines: () => [], greeting: '谢谢惠顾' },
)
</script>

<template>
  <div class="text-center">
    <p class="text-[0.8125rem] leading-none tracking-[0.28em] text-ink" style="text-indent: 0.28em">
      {{ greeting }}
    </p>

    <p v-for="line in lines" :key="line" class="machine mt-2 leading-relaxed">
      {{ line }}
    </p>

    <div class="mt-4">
      <Barcode :value="code" />
    </div>
  </div>
</template>
