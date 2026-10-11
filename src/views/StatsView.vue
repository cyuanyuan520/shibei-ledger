<script setup lang="ts">
/**
 * 统计。
 *
 * Phase 4 落地：分类占比、月度趋势、环比。
 * 图表一律走墨线风格 —— 账簿不用色块表达比例，用线和刻度。
 */
import LedgerEmpty from '@/components/LedgerEmpty.vue'
import LedgerHead from '@/components/LedgerHead.vue'
</script>

<template>
  <div>
    <LedgerHead />

    <div class="page-x mt-5">
      <LedgerEmpty
        headline="还没有可以统计的账目。"
        hint="记过几笔之后，这里会按月列出分类占比与走势。"
      />
    </div>
  </div>
</template>
