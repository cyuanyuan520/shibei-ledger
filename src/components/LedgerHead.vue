<script setup lang="ts">
/**
 * 账簿抬头。
 *
 * 形制取自真账页：左侧是醒目的月份，右侧是年份，下面一条单横线把抬头与账身分开。
 * 各页共用同一个抬头，是「这是一本账簿」这件事的视觉锚点。
 *
 * 传 title 时用文字替代月份 —— 设置页这类非月份页面也保持同一抬头形制，
 * 而不是退化成另一套导航栏。
 *
 * 右侧默认显示年份；传 aside 插槽可换成别的东西（流水页在那里放月份切换），
 * 但抬头本身的形制不变。
 */
import { computed } from 'vue'
import { monthName } from '@/lib/date'

const props = defineProps<{
  /** 用文字标题替代月份（如「设置」） */
  title?: string
  /** 1–12，默认当前月 */
  month?: number
  /** 默认当前年 */
  year?: number
}>()

const now = new Date()
const heading = computed(() => props.title ?? monthName(props.month ?? now.getMonth() + 1))
const yearLabel = computed(() => String(props.year ?? now.getFullYear()))
</script>

<template>
  <header class="page-x pt-7">
    <div class="flex items-baseline justify-between gap-4">
      <h1
        class="font-serif text-[1.75rem] leading-none font-semibold tracking-wide text-ink"
      >
        {{ heading }}
      </h1>
      <slot name="aside">
        <span class="num text-[0.8125rem] leading-none text-ink-faint">{{ yearLabel }}</span>
      </slot>
    </div>
    <div class="rule-t mt-3.5"></div>
  </header>
</template>
