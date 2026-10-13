<script setup lang="ts">
/** 账单背景与内容分层，投影仅作用于背景，避免文字模糊。 */
import { computed, onMounted, ref } from 'vue'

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

/** 入场延迟最多 90ms；仅裁切内容层，保留容器外的撕边。 */
const el = ref<HTMLElement | null>(null)
const delay = ref(0)

onMounted(() => {
  const parent = el.value?.parentElement
  if (!parent || !el.value) return
  const siblings = [...parent.querySelectorAll(':scope > .receipt')]
  delay.value = Math.min(Math.max(siblings.indexOf(el.value), 0), 3) * 30
})
</script>

<template>
  <section ref="el" class="receipt">
    <!-- 纸。对辅助技术隐藏：它是背景，不承载任何信息。 -->
    <div class="receipt-paper" :class="tearClass" aria-hidden="true"></div>

    <div
      class="receipt-body receipt-print"
      :class="flush ? '' : 'px-5 py-4'"
      :style="{ animationDelay: `${delay}ms` }"
    >
      <slot />
    </div>
  </section>
</template>
