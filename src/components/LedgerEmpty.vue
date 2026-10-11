<script setup lang="ts">
/**
 * 空账簿的说明。
 *
 * 用黑体而不是宋体：这是应用在对你说话，不是账簿在印刷。
 * 宋体在手机的小字号下笔画会发虚，只适合承担短标签与抬头。
 *
 * 空屏是一次邀请，不是一句道歉。所以这里不写「暂无数据」，
 * 而是说清楚这本账簿现在是什么状态、接下来会发生什么。
 * 不解释、不卖萌、不用感叹号。
 */
defineProps<{ headline: string; hint?: string }>()
</script>

<template>
  <div class="page-x py-10">
    <p class="text-[0.9375rem] leading-relaxed text-ink-soft">{{ headline }}</p>
    <p v-if="hint" class="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-faint">{{ hint }}</p>
  </div>
</template>
