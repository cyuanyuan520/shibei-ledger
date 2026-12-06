<script setup lang="ts">
/** 圆环图：占比由墨色深浅表示，选中某段时其余段变浅以便对照。 */
import { computed } from 'vue'
import { DIMMED_RATIO, type DonutTone } from '@/lib/chart'

export interface DonutSegment {
  key: string
  share: number
  tone: DonutTone
}

const props = defineProps<{
  segments: DonutSegment[]
  activeKey: string | null
  label: string
  centerTop: string
  centerBottom: string
}>()

/** 直接点圆环上的某段，与点图例同等效果。 */
const emit = defineEmits<{ select: [key: string] }>()

const RADIUS = 36
const STROKE = 16
/** 段与段之间留一道纸色缝隙。 */
const GAP = 2.5
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const arcs = computed(() => {
  const visible = props.segments.filter((segment) => segment.share > 0)
  let travelled = 0
  return visible.map((segment, index) => {
    const span = CIRCUMFERENCE * segment.share
    // 最后一段不留缺口，否则首尾之间会多一道空白。
    const gap = index === visible.length - 1 ? 0 : Math.min(GAP, span / 3)
    const length = Math.max(span - gap, 0.4)
    const arc = {
      key: segment.key,
      dash: `${length} ${CIRCUMFERENCE - length}`,
      offset: -travelled,
      tone: segment.tone,
      // 选中段一律用满墨色，其余段变淡，避免浅色段选中后看不出变化。
      opacity: props.activeKey === null
        ? segment.tone.opacity
        : props.activeKey === segment.key ? 1 : segment.tone.opacity * DIMMED_RATIO,
    }
    travelled += span
    return arc
  })
})
</script>

<template>
  <div class="relative" data-stats-donut>
    <svg viewBox="0 0 100 100" class="size-full" role="img" :aria-label="label">
      <circle cx="50" cy="50" :r="RADIUS" fill="none" :stroke-width="STROKE" class="stroke-rule-soft" />
      <circle
        v-for="arc in arcs"
        :key="arc.key"
        cx="50"
        cy="50"
        :r="RADIUS"
        fill="none"
        :stroke-width="STROKE"
        :style="{ stroke: arc.tone.color, strokeOpacity: arc.opacity }"
        :stroke-dasharray="arc.dash"
        :stroke-dashoffset="arc.offset"
        transform="rotate(-90 50 50)"
        class="cursor-pointer"
        :data-donut-key="arc.key"
        @click="emit('select', arc.key)"
      />
    </svg>

    <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
      <p class="machine max-w-[4.5rem] truncate">{{ centerTop }}</p>
      <p class="num text-[0.8125rem] leading-tight text-ink">{{ centerBottom }}</p>
    </div>
  </div>
</template>
