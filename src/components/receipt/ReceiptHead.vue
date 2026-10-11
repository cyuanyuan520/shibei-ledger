<script setup lang="ts">
/**
 * 小票抬头。
 *
 * 两种排法，对应两种小票：
 *
 *   center   月结单。店名居中、字距拉开、下面一行是月份与单号。
 *            居中的大字距标题就是小票最容易被认出的那一处形制，
 *            而它在这里不是装饰 —— 它把「这是一张票据」这件事一眼说清楚。
 *
 *   between  日票。左边日期、右边单号，一行读完。
 *            一天一张票，抬头不能占掉四行，否则票身会被挤到屏幕外面。
 *
 * 字号用 18px 而不是随手的 17px：点阵字体只有在设计尺寸（12px）的整数倍下才锐利，
 * 18px 在 2 倍屏上正好是 3×，点的大小严格一致。17px 会是 2.83×，
 * 点在大 2 与小 3 个设备像素之间跳，抬头这种大字上看得出来。
 *
 * 字距是这套设计里少数几个「没有信息量但必须有」的东西：
 * 小票的店名就是那样打的。它只出现在抬头这一处，别处不用 ——
 * 拉开字距如果到处都是，就不再是头牌了。
 */
withDefaults(
  defineProps<{
    title: string
    subtitle?: string | null
    /** 票据编号。真实小票把它当机器信息打在小字里 */
    code?: string | null
    align?: 'center' | 'between'
  }>(),
  { align: 'center', subtitle: null, code: null },
)
</script>

<template>
  <div v-if="align === 'center'" class="text-center">
    <h1
      class="font-mono text-[1.125rem] leading-none font-medium tracking-[0.3em] text-ink"
      style="text-indent: 0.32em"
    >
      {{ title }}
    </h1>
    <p v-if="subtitle" class="num mt-2 text-[0.75rem] leading-none text-ink-soft">
      {{ subtitle }}
    </p>
    <p v-if="code" class="machine mt-1.5 leading-none">{{ code }}</p>
  </div>

  <div v-else class="flex items-baseline justify-between gap-3">
    <h2 class="num text-[0.9375rem] leading-none font-medium text-ink">{{ title }}</h2>
    <span v-if="code" class="machine leading-none">{{ code }}</span>
  </div>
</template>
