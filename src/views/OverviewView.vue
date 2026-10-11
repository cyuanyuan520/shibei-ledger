<script setup lang="ts">
/**
 * 概览 —— 翻开账簿先看结算。
 *
 * 三个数字（支出 / 收入 / 结余）右对齐在同一列，中间用账簿的结算双横线隔开，
 * 于是可以竖着读成一式算术。这是整套设计的落点，其它元素都为它让路。
 *
 * 本期流水列表在 Phase 3 接入；这里先如实呈现一本空账簿的样子。
 */
import LedgerEmpty from '@/components/LedgerEmpty.vue'
import LedgerHead from '@/components/LedgerHead.vue'
import LedgerSettlement from '@/components/LedgerSettlement.vue'
</script>

<template>
  <div>
    <LedgerHead />

    <!-- 尚无数据时金额列显示「—」而不是 0.00：
         「还没有」和「是零」是两件不同的事，账簿不该把它们混为一谈。 -->
    <LedgerSettlement :expense-cents="null" :income-cents="null" :balance-cents="null" />

    <div class="page-x mt-10">
      <h2 class="font-serif text-[0.9375rem] font-semibold text-ink">最近几笔</h2>
      <div class="rule-t mt-2.5"></div>
    </div>

    <LedgerEmpty headline="本月还没有记过一笔。" hint="记下的第一笔会出现在这里。" />
  </div>
</template>
