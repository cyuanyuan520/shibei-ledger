<script setup lang="ts">
/**
 * 小票底部的条码。
 *
 * ── 它是真的编码，不是随便画的条纹 ──
 *
 * 用一个确定性哈希把传入的字符串变成一串条宽。同一个编号永远得到同一张条码 ——
 * 所以它是那张票的**视觉指纹**，而不是装饰。截图上两张日期不同的小票，
 * 条码也一定不同，这正是真实小票的样子。
 *
 * 它不可被扫码枪读出（那需要完整的 Code128 编码表与校验位），
 * 这一点在代码里说清楚，免得下一个人以为它能扫。
 *
 * 用纯 div 而不是 canvas 或 svg：它只是一串等高的竖条，
 * div 能被 CSS 直接排版，也随主题色走（--ink），不需要额外处理。
 */
import { computed } from 'vue'

const props = withDefaults(defineProps<{ value: string; height?: number }>(), { height: 30 })

/**
 * FNV-1a 起步，再用 splitmix 的位移常量搅 32 轮。
 *
 * 不用 Math.random：那会让每次重渲染都得到不同的条码，
 * 同一张小票在两次渲染之间「变了一个样」—— 而小票是不该变的纸。
 * 也不用简单的 `charCodeAt(i) % 4`：相邻字符串会产生几乎一样的条码，
 * 而那正好毁掉「不同的小票看起来不同」这件事。
 */
function barsFor(value: string, count = 46): number[] {
  let hash = 2166136261
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 16777619)
  }

  const bars: number[] = []
  for (let i = 0; i < count; i += 1) {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507)
    hash ^= hash >>> 13
    // 1–4 的条宽，避免出现 0（0 宽的条会让两段留白连在一起，读起来像缺了一块）
    bars.push(((hash >>> 11) & 3) + 1)
  }
  return bars
}

const bars = computed(() => barsFor(props.value))
</script>

<template>
  <!-- 纯黑白体系里条码就是墨色的条。它属于「机器读的部分」，
       所以连同下面的编号一起用 .machine 的字距与颜色。 -->
  <div class="flex flex-col items-center" aria-hidden="true">
    <div class="flex items-end gap-[2px]" :style="{ height: `${height}px` }">
      <span
        v-for="(width, index) in bars"
        :key="index"
        class="h-full bg-ink"
        :style="{ width: `${width}px` }"
      ></span>
    </div>
    <span class="num mt-1.5 text-[0.625rem] tracking-[0.2em] text-ink-faint">{{ value }}</span>
  </div>
</template>
