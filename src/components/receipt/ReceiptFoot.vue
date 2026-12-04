<script setup lang="ts">
/** 账单页脚，显示统计说明与条码。 */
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
    <p class="receipt-greeting text-[0.8125rem] leading-none tracking-[0.28em] text-ink" style="text-indent: 0.28em">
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
