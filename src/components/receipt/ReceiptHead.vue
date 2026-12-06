<script setup lang="ts">
/** 账单抬头，支持居中与左右排列；18px 字号适配点阵字体。 */
withDefaults(
  defineProps<{
    title: string
    subtitle?: string | null
    /** 账单编号。 */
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

  <div v-else>
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="num text-[0.9375rem] leading-none font-medium text-ink">{{ title }}</h2>
      <span v-if="code" class="machine leading-none">{{ code }}</span>
      <slot name="aside" />
    </div>
    <p v-if="subtitle" class="num mt-2 text-[0.75rem] leading-none text-ink-soft">
      {{ subtitle }}
    </p>
  </div>
</template>
