<script setup lang="ts">
import type { DialogContentEmits, DialogContentProps } from "reka-ui"
import type { HTMLAttributes } from "vue"
import { onScopeDispose, ref, watch } from "vue"
import { animate, type AnimationPlaybackControls } from 'motion'
import {
  applySheetRubberBand,
  canAnimate,
  sheetReboundSpring,
  shouldDismissSheet,
  stopAnimation,
  trackAnimation,
} from '@/lib/motion'
import { X } from "@lucide/vue"
import { reactiveOmit } from "@vueuse/core"
import {
  DialogClose,
  DialogContent,
  DialogPortal,
  useForwardPropsEmits,
  injectDialogRootContext,
} from "reka-ui"
import { cn } from "@/lib/utils"
import SheetOverlay from "./SheetOverlay.vue"

interface SheetContentProps extends DialogContentProps {
  class?: HTMLAttributes["class"]
  side?: "top" | "right" | "bottom" | "left"
}

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(defineProps<SheetContentProps>(), {
  side: "right",
})
const emits = defineEmits<DialogContentEmits>()

const delegatedProps = reactiveOmit(props, "class", "side")

const forwarded = useForwardPropsEmits(delegatedProps, emits)
const context = injectDialogRootContext()
const dragOffset = ref(0)
const dragging = ref(false)
let gesture: {
  element: HTMLElement
  start: number
  at: number
  lastY: number
  lastAt: number
  velocity: number
  height: number
  pointer: number
} | null = null
let rebound: AnimationPlaybackControls | undefined

function startDrag(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return
  const handle = event.currentTarget as HTMLElement
  const element = handle.closest<HTMLElement>('[data-slot="sheet-content"]')
  if (!element) return
  stopAnimation(rebound)
  element.style.removeProperty('--sheet-drag-y')
  handle.setPointerCapture(event.pointerId)
  gesture = {
    element,
    start: event.clientY,
    at: event.timeStamp,
    lastY: event.clientY,
    lastAt: event.timeStamp,
    velocity: 0,
    height: element.offsetHeight,
    pointer: event.pointerId,
  }
  dragging.value = true
  dragOffset.value = 0
}

function moveDrag(event: PointerEvent) {
  if (!gesture || gesture.pointer !== event.pointerId) return
  const dt = Math.max(1, event.timeStamp - gesture.lastAt)
  const instantVelocity = (event.clientY - gesture.lastY) / dt
  gesture.velocity = gesture.velocity * 0.45 + instantVelocity * 0.55
  gesture.lastY = event.clientY
  gesture.lastAt = event.timeStamp

  const raw = event.clientY - gesture.start
  const offset = applySheetRubberBand(raw)
  dragOffset.value = Math.max(0, offset)
  // translate 与进出场 transform 独立，拖动不争抢动画属性。
  gesture.element.style.translate = `0 ${offset}px`
}

function endDrag(event: PointerEvent, cancelled = false) {
  if (!gesture || gesture.pointer !== event.pointerId) return
  const current = gesture
  gesture = null
  dragging.value = false
  const distance = Math.max(0, event.clientY - current.start)
  if (
    !cancelled &&
    shouldDismissSheet(distance, event.timeStamp - current.at, current.height, current.velocity)
  ) {
    // 把当前拖动位置交给退出关键帧起点，松手到离场完全连续无跳帧。
    current.element.style.setProperty('--sheet-drag-y', `${dragOffset.value}px`)
    current.element.style.removeProperty('translate')
    context.onOpenChange(false)
  } else {
    if (canAnimate(current.element)) {
      rebound = trackAnimation(animate(current.element, { translate: '0 0px' }, sheetReboundSpring))
    } else current.element.style.translate = '0 0px'
    dragOffset.value = 0
  }
}

watch(context.open, (open) => {
  if (open) {
    stopAnimation(rebound)
    context.contentElement.value?.style.removeProperty('translate')
    context.contentElement.value?.style.removeProperty('--sheet-drag-y')
    dragOffset.value = 0
    dragging.value = false
    gesture = null
  }
})
onScopeDispose(() => { stopAnimation(rebound); gesture = null })
</script>

<template>
  <DialogPortal>
    <SheetOverlay
      :style="{
        opacity: 1 - Math.min(0.65, dragOffset / 480),
        transition: dragging ? 'none' : 'opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }"
    />
    <DialogContent
      data-slot="sheet-content"
      :data-side="side"
      :class="cn(
        'bg-background fixed z-50 flex flex-col gap-4 shadow-lg',
        side !== 'bottom' && 'data-[state=open]:animate-in data-[state=closed]:animate-out transition ease-in-out data-[state=closed]:duration-250 data-[state=open]:duration-350',
        side === 'right'
          && 'data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm',
        side === 'left'
          && 'data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm',
        side === 'top'
          && 'data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b',
        side === 'bottom' && 'inset-x-0 bottom-0 h-auto border-t',
        props.class)"
      v-bind="{ ...$attrs, ...forwarded }"
    >
      <div v-if="side === 'bottom'" class="sheet-grip" data-sheet-handle aria-hidden="true"
        @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag($event)" @pointercancel="endDrag($event, true)" @lostpointercapture="endDrag($event, true)">
        <span />
      </div>
      <div class="sheet-scroll"><slot /></div>

      <DialogClose
        class="ring-offset-background focus:ring-ring data-[state=open]:bg-secondary absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
      >
        <X class="size-4" />
        <span class="sr-only">关闭</span>
      </DialogClose>
    </DialogContent>
  </DialogPortal>
</template>
