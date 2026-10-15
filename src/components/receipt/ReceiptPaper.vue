<script setup lang="ts">
/** 账单背景与内容分层，投影仅作用于背景，避免文字模糊。 */
import { computed, ref } from 'vue'
import { useReceiptReveal } from '@/lib/motion'

const props = withDefaults(
  defineProps<{
    tear?: 'both' | 'top' | 'bottom' | 'none'
    /** 去掉左右内边距，由内容自己控制（列表类内容用得上） */
    flush?: boolean
  }>(),
  { tear: 'both', flush: false },
)

const tearClass = computed(
  () =>
    ({ both: 'tear', top: 'tear-t', bottom: 'tear-b', none: '' })[props.tear],
)
const element = ref<HTMLElement | null>(null)
useReceiptReveal(element)

</script>

<template>
  <section ref="element" class="receipt">
    <!-- 纸。对辅助技术隐藏：它是背景，不承载任何信息。 -->
    <div class="receipt-paper" :class="tearClass" aria-hidden="true"></div>

    <div
      class="receipt-body"
      :class="flush ? '' : 'px-5 py-4'"
    >
      <slot />
    </div>
  </section>
</template>
