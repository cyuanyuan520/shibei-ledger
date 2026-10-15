<script setup lang="ts" generic="T extends string">
import { animate, type AnimationPlaybackControls } from 'motion'
import { nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import { canAnimate, motionSpring, stopAnimation, trackAnimation } from '@/lib/motion'

const props = defineProps<{
  options: readonly { value: T; label: string }[]
  label: string
  idPrefix: string
  controls?: string
}>()
const model = defineModel<T>({ required: true })
const container = ref<HTMLElement | null>(null)
const indicator = ref<HTMLElement | null>(null)
let animation: AnimationPlaybackControls | undefined
let observer: ResizeObserver | undefined
let positioned = false

function position() {
  const active = container.value?.querySelector<HTMLElement>('[aria-selected="true"]')
  const target = indicator.value
  if (!active || !target) return
  const transform = `translateX(${active.offsetLeft}px)`
  stopAnimation(animation)
  if (positioned && canAnimate(target)) animation = trackAnimation(animate(target,
    { transform, width: `${active.offsetWidth}px` }, motionSpring))
  else { target.style.transform = transform; target.style.width = `${active.offsetWidth}px` }
  positioned = true
}

function onKeydown(event: KeyboardEvent, index: number) {
  const count = props.options.length
  const next = event.key === 'ArrowLeft' ? (index - 1 + count) % count
    : event.key === 'ArrowRight' ? (index + 1) % count
      : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null
  if (next === null) return
  event.preventDefault()
  model.value = props.options[next]!.value
  container.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}

watch(model, () => void nextTick(position))
onMounted(() => {
  position()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(position)
    if (container.value) observer.observe(container.value)
  }
})
onScopeDispose(() => { observer?.disconnect(); stopAnimation(animation) })
</script>

<template>
  <div ref="container" role="tablist" :aria-label="label" class="segmented-control relative inline-flex w-fit max-w-full self-start overflow-hidden rounded-md border border-ink/25">
    <span ref="indicator" class="pointer-events-none absolute inset-y-0 left-0 bg-ink" aria-hidden="true" data-segment-indicator />
    <button
      v-for="(option, index) in options" :id="`${idPrefix}-${option.value}-tab`" :key="option.value"
      type="button" role="tab" :aria-selected="model === option.value" :aria-controls="controls"
      :tabindex="model === option.value ? 0 : -1"
      class="relative z-1 h-8 px-2.5 text-[0.75rem] leading-none transition-colors focus-visible:[outline-offset:-2px]"
      :class="model === option.value ? 'font-medium text-paper' : 'text-ink-soft'"
      @click="model = option.value" @keydown="onKeydown($event, index)"
    >{{ option.label }}</button>
  </div>
</template>
