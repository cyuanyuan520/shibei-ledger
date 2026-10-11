<script setup lang="ts">
/**
 * 统计。
 *
 * Phase 4 落地：分类占比、月度趋势、环比。
 *
 * 图表一律走小票语言：不用色块表达比例，因为这套设计里没有第二种颜色。
 * 比例靠**行宽**（一条墨条的长度）与**数字**表达 —— 而数字本来就是
 * 小票最擅长的事。等宽字体让同一列的比例数能竖着比。
 */
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
</script>

<template>
  <div class="px-3 pt-4 pb-6">
    <header class="mb-3 px-2">
      <h1 class="font-mono text-[1.75rem] leading-none font-medium tracking-[0.06em] text-ink">
        统计
      </h1>
    </header>

    <ReceiptPaper>
      <ReceiptHead title="统计分析" subtitle="尚未启用" />

      <div class="mt-4">
        <ReceiptRule variant="perf" />
      </div>

      <p class="py-8 text-center text-[0.875rem] leading-relaxed text-ink-soft">
        还没有可以统计的账目
      </p>

      <p class="pb-2 text-center text-[0.6875rem] leading-relaxed text-ink-faint">
        记过几笔之后，这里会按月列出分类占比与走势
      </p>

      <div class="pt-4">
        <ReceiptRule variant="perf" />
      </div>

      <p class="machine pt-4 text-center leading-relaxed">
        比例用墨条的长度表达<br />
        而不是色块 —— 小票只有一种颜色
      </p>
    </ReceiptPaper>
  </div>
</template>
