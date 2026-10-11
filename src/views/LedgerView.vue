<script setup lang="ts">
/**
 * 流水 —— 账簿的账身。
 *
 * 结构完全照搬真账页：
 *   日期栏（日 + 星期）在最左，成组的分录列在下方，组与组之间用单横线，
 *   每天结束时用双横线画一道「日计」。
 *
 * Phase 3 接入真实数据与按日分组；这里先立住形制。
 */
import LedgerEmpty from '@/components/LedgerEmpty.vue'
import LedgerHead from '@/components/LedgerHead.vue'
</script>

<template>
  <div>
    <LedgerHead />

    <div class="page-x mt-5">
      <LedgerEmpty
        headline="这个月还没有流水。"
        hint="每一笔都会按日结在这里，并在每日末尾算出日计。"
      />
    </div>
  </div>
</template>
