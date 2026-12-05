<script setup lang="ts">
/** 底部导航：收银机像素 LCD 屏风与实体快捷键按压反馈。 */
import { ChartColumn, Plus, Rows3, ScrollText, Settings2 } from '@lucide/vue'
import { onBeforeUnmount, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { openTxnSheet, useTxnSheet } from '@/composables/useTxnSheet'

const { open } = useTxnSheet()

const left = [
  { name: 'overview', label: '概览', icon: ScrollText },
  { name: 'ledger', label: '流水', icon: Rows3 },
] as const

const right = [
  { name: 'stats', label: '统计', icon: ChartColumn },
  { name: 'settings', label: '设置', icon: Settings2 },
] as const

/** 当前页使用 aria-current 属性样式，避免同属性工具类受输出顺序影响。 */
const itemClass = [
  'nav-action nav-lcd-tab',
  'relative flex h-14 flex-col items-center justify-end gap-[7px] pb-[7px]',
  'font-mono text-paper/55 transition-colors active:text-paper',
  'aria-[current=page]:text-paper',
  '[&[aria-current=page]_svg]:stroke-[2.3]',
  '[&[aria-current=page]_span]:font-medium',
].join(' ')

/** 实体键帽按压最短驻留时长，确保轻触也能看到完整下压与回弹。 */
const MIN_PRESS_MS = 95
const composePressed = ref(false)
let pressedAt = 0
let pointerHandled = false
let releaseTimer: ReturnType<typeof setTimeout> | null = null

function clearReleaseTimer(): void {
  if (releaseTimer !== null) {
    clearTimeout(releaseTimer)
    releaseTimer = null
  }
}

function pressCompose(vibrate: boolean): void {
  clearReleaseTimer()
  pressedAt = Date.now()
  composePressed.value = true
  if (vibrate) navigator.vibrate?.(10)
}

function releaseCompose(immediate = false): void {
  clearReleaseTimer()
  if (!composePressed.value) return
  if (immediate) {
    composePressed.value = false
    return
  }
  const remaining = MIN_PRESS_MS - (Date.now() - pressedAt)
  if (remaining <= 0) {
    composePressed.value = false
    return
  }
  releaseTimer = setTimeout(() => {
    composePressed.value = false
    releaseTimer = null
  }, remaining)
}

function onComposePointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  pointerHandled = true
  pressCompose(true)
}

function onComposePointerUp(): void {
  releaseCompose()
}

function onComposePointerCancel(): void {
  pointerHandled = false
  releaseCompose(true)
}

function onComposeKeyDown(event: KeyboardEvent): void {
  if (event.repeat) return
  if (event.key === 'Enter' || event.key === ' ') {
    pressCompose(false)
  }
}

function onComposeKeyUp(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ') {
    releaseCompose()
  }
}

function onComposeClick(): void {
  if (!pointerHandled && !composePressed.value) {
    pressCompose(false)
    releaseCompose()
  }
  pointerHandled = false
  openTxnSheet()
}

onBeforeUnmount(clearReleaseTimer)
</script>

<template>
  <nav
    class="app-nav fixed inset-x-0 bottom-0 z-40 bg-ink"
    aria-label="主导航"
  >
    <!-- 导航和手势区共用黑色背景，按钮随安全区下沉。 -->
    <div class="bg-ink pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <div class="nav-console mx-auto max-w-[25rem] px-2 py-[5px]">
        <ul class="nav-lcd-screen grid grid-cols-5">
          <li v-for="item in left" :key="item.name" class="nav-lcd-cell">
            <RouterLink :to="{ name: item.name }" :class="itemClass">
              <component
                :is="item.icon"
                :size="18"
                :stroke-width="1.8"
                class="relative z-[1]"
                aria-hidden="true"
              />
              <span class="relative z-[1] text-[0.75rem] leading-none tracking-[0.04em]">
                {{ item.label }}
              </span>
            </RouterLink>
          </li>

          <li class="nav-lcd-cell nav-compose-cell">
            <button
              type="button"
              class="nav-action nav-compose-btn flex h-14 w-full select-none flex-col items-center justify-end gap-[4px] pb-[7px] font-mono text-paper/90 transition-colors active:text-paper"
              :class="{ 'is-pressed': composePressed, 'is-open': open }"
              :aria-pressed="open"
              @pointerdown="onComposePointerDown"
              @pointerup="onComposePointerUp"
              @pointerleave="onComposePointerCancel"
              @pointercancel="onComposePointerCancel"
              @keydown="onComposeKeyDown"
              @keyup="onComposeKeyUp"
              @click="onComposeClick"
            >
              <span class="nav-key-well" aria-hidden="true">
                <span class="nav-keycap" :class="{ 'nav-compose-open': open }">
                  <Plus
                    :size="16"
                    :stroke-width="2.6"
                    class="nav-keycap-glyph"
                    aria-hidden="true"
                  />
                </span>
              </span>
              <span class="nav-compose-label text-[0.75rem] leading-none tracking-[0.04em]">
                记一笔
              </span>
            </button>
          </li>

          <li v-for="item in right" :key="item.name" class="nav-lcd-cell">
            <RouterLink :to="{ name: item.name }" :class="itemClass">
              <component
                :is="item.icon"
                :size="18"
                :stroke-width="1.8"
                class="relative z-[1]"
                aria-hidden="true"
              />
              <span class="relative z-[1] text-[0.75rem] leading-none tracking-[0.04em]">
                {{ item.label }}
              </span>
            </RouterLink>
          </li>
        </ul>
      </div>
    </div>
  </nav>
</template>
