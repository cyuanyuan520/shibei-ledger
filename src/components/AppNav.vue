<script setup lang="ts">
/** 小票机面板与记账快捷键。 */
import { onBeforeUnmount, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { openTxnSheet, useTxnSheet } from '@/composables/useTxnSheet'

const { open } = useTxnSheet()

const actions = [
  { name: 'overview', label: '概览' },
  { name: 'ledger', label: '流水' },
  { name: 'compose', label: '记一笔' },
  { name: 'stats', label: '统计' },
  { name: 'settings', label: '设置' },
] as const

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
  <nav class="app-nav fixed inset-x-0 bottom-0 z-40" aria-label="主导航">
    <div class="nav-console">
      <div class="nav-slot" aria-hidden="true"></div>

      <div class="nav-bezel">
        <ul class="nav-lcd-screen">
          <li v-for="item in actions" :key="item.name" class="nav-lcd-cell">
            <button
              v-if="item.name === 'compose'"
              type="button"
              class="nav-action nav-compose-btn"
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
                  <span class="nav-keycap-glyph"></span>
                </span>
              </span>
              <span>{{ item.label }}</span>
            </button>

            <RouterLink v-else :to="{ name: item.name }" class="nav-action nav-lcd-tab">
              <span class="nav-pixel-icon" :data-icon="item.name" aria-hidden="true"></span>
              <span>{{ item.label }}</span>
            </RouterLink>
          </li>
        </ul>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.app-nav {
  padding-left: env(safe-area-inset-left, 0px);
  padding-right: env(safe-area-inset-right, 0px);
  padding-bottom: env(safe-area-inset-bottom, 0px);
  /* 槽口保留原生滚动与票面点击，机壳挡住下方内容。 */
  pointer-events: none;
}

.app-nav::before {
  content: '';
  position: absolute;
  inset: var(--printer-slot-height) 0 0;
  max-width: calc(var(--printer-width) + env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px));
  margin-inline: auto;
  background: linear-gradient(to bottom, var(--paper-sunk), var(--printer-case) 24px);
  border-top: 1px solid var(--rule);
  box-shadow: 0 -1px rgb(10 10 10 / 0.06), inset 0 1px var(--paper);
  pointer-events: auto;
}

.nav-console {
  position: relative;
  max-width: var(--printer-width);
  margin-inline: auto;
}

/* 前沿盖住票面，透明的槽内仍能看到经过的纸。 */
.nav-slot {
  position: relative;
  height: var(--printer-slot-height);
  margin-inline: var(--printer-slot-gutter);
  border-inline: 1px solid var(--ink-faint);
  border-bottom: 3px solid var(--ink-faint);
  background: linear-gradient(to top, rgb(10 10 10 / 0.26), transparent 6px);
  box-shadow: inset 0 -1px rgb(10 10 10 / 0.22), 0 1px var(--paper);
}

.nav-bezel {
  height: var(--printer-face-height);
  padding: 7px 0.75rem;
  pointer-events: auto;
}

.nav-lcd-screen {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  height: 100%;
  padding: 2px;
  border: 1px solid var(--perf);
  background:
    radial-gradient(circle, rgb(10 10 10 / 0.12) 0.55px, transparent 0.85px) 0 0 / 3px 3px,
    linear-gradient(var(--rule-soft), var(--paper-sunk));
  box-shadow: inset 0 2px 4px rgb(10 10 10 / 0.12), 0 1px var(--paper);
}

.nav-lcd-cell + .nav-lcd-cell {
  border-inline-start: 1px dotted var(--perf);
}

.nav-action {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 4px;
  color: var(--ink-soft);
  font: 0.75rem / 1 var(--font-mono);
  white-space: nowrap;
  user-select: none;
}

.nav-lcd-tab[aria-current=page] {
  background-color: rgb(10 10 10 / 0.08);
  box-shadow: inset 0 1px rgb(10 10 10 / 0.1);
  color: var(--ink);
}

.nav-lcd-tab[aria-current=page]::after {
  content: '';
  position: absolute;
  inset-block-end: 3px;
  width: 8px;
  height: 2px;
  background: currentColor;
}

.nav-action:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -3px;
}

.nav-lcd-tab:active {
  box-shadow: inset 0 0 0 2px currentColor;
}

.nav-pixel-icon {
  width: 16px;
  height: 16px;
  background-repeat: no-repeat;
}

.nav-pixel-icon[data-icon='overview'] {
  position: relative;
}

.nav-pixel-icon[data-icon='overview']::before {
  content: '';
  position: absolute;
  inset: 0;
  background: currentColor;
  clip-path: polygon(evenodd,
    2px 0, 12px 0, 12px 2px, 14px 2px, 14px 16px, 10px 16px, 10px 14px,
    6px 14px, 6px 16px, 2px 16px, 2px 0,
    4px 2px, 4px 12px, 12px 12px, 12px 4px, 10px 4px, 10px 2px, 4px 2px
  );
}

.nav-pixel-icon[data-icon='overview']::after {
  content: '';
  position: absolute;
  inset: 5px auto auto 6px;
  width: 4px;
  height: 2px;
  background: currentColor;
  box-shadow: 0 4px currentColor;
}

.nav-pixel-icon[data-icon='ledger'] {
  background:
    repeating-linear-gradient(to bottom, currentColor 0 2px, transparent 2px 5px) 0 2px / 2px 12px no-repeat,
    repeating-linear-gradient(to bottom, currentColor 0 2px, transparent 2px 5px) 5px 2px / 11px 12px no-repeat;
}

.nav-pixel-icon[data-icon='stats'] {
  background:
    linear-gradient(currentColor 0 0) 1px bottom / 3px 7px no-repeat,
    linear-gradient(currentColor 0 0) center bottom / 4px 15px no-repeat,
    linear-gradient(currentColor 0 0) 12px bottom / 3px 11px no-repeat;
}

.nav-pixel-icon[data-icon='settings'] {
  background:
    linear-gradient(currentColor 0 0) 3px 0 / 4px 6px no-repeat,
    linear-gradient(currentColor 0 0) 9px 10px / 4px 6px no-repeat,
    repeating-linear-gradient(to bottom, currentColor 0 2px, transparent 2px 10px) 0 2px / 100% 12px no-repeat;
}

.nav-compose-btn {
  gap: 3px;
}

.nav-key-well {
  display: grid;
  width: min(40px, 90%);
  height: 24px;
  padding: 1px 2px 4px;
  background: var(--rule);
  box-shadow: inset 0 1px 2px rgb(10 10 10 / 0.24), 0 1px var(--paper);
}

.nav-keycap {
  display: grid;
  place-items: center;
  color: var(--ink);
  background: var(--paper);
  box-shadow: inset 0 0 0 1px var(--rule), 0 3px var(--perf);
  transition: transform var(--spring-control, var(--motion-quick) var(--ease-out)), box-shadow var(--motion-quick);
}

.nav-keycap-glyph {
  width: 12px;
  height: 12px;
  background:
    linear-gradient(currentColor 0 0) center / 2px 100% no-repeat,
    linear-gradient(currentColor 0 0) center / 100% 2px no-repeat;
  transition: transform var(--spring-control, var(--motion-quick) var(--ease-out));
}

.nav-compose-open {
  transform: translateY(1px);
  box-shadow: inset 0 0 0 1px var(--rule), 0 2px var(--perf);
  background: var(--paper-sunk);
}

.nav-compose-open .nav-keycap-glyph {
  transform: rotate(45deg);
}

.nav-compose-btn:active .nav-keycap,
.nav-compose-btn.is-pressed .nav-keycap {
  transform: translateY(3px);
  box-shadow: inset 0 1px 2px var(--perf);
  background: var(--paper-sunk);
  transition-duration: 45ms;
}

@media (prefers-reduced-motion: reduce) {
  .nav-compose-open,
  .nav-compose-open .nav-keycap-glyph,
  .nav-compose-btn:active .nav-keycap,
  .nav-compose-btn.is-pressed .nav-keycap {
    transform: none;
  }
}
</style>
