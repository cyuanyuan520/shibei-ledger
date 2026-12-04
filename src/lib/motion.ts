/** 统一运动参数。金额始终即时更新，动画只作用于呈现。 */
import { animate, inView, spring, type AnimationPlaybackControls } from 'motion'
import { onMounted, onScopeDispose, type ObjectDirective, type Ref } from 'vue'

export const motionSpring = { type: 'spring', visualDuration: 0.24, bounce: 0.06 } as const
export const sheetReboundSpring = { type: 'spring', visualDuration: 0.28, bounce: 0.08 } as const
export const receiptEase = [0.22, 1, 0.36, 1] as const
const running = new Set<AnimationPlaybackControls>()

export function canAnimate(element: Element): boolean {
  return element.isConnected && typeof element.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function trackAnimation(animation: AnimationPlaybackControls): AnimationPlaybackControls {
  running.add(animation)
  void animation.finished.then(() => running.delete(animation), () => running.delete(animation))
  return animation
}

export function stopAnimation(animation?: AnimationPlaybackControls): void {
  if (!animation) return
  running.delete(animation)
  animation.stop()
}

export function installMotion(): void {
  const root = document.documentElement
  // Motion 生成物理弹簧曲线，CSS 负责合成，保留旧浏览器的贝塞尔回退。
  if (CSS.supports('animation-timing-function', 'linear(0, 1)')) {
    root.style.setProperty('--spring-panel', String(spring(0.28, 0.04)))
    root.style.setProperty('--spring-page', String(spring(0.22, 0.02)))
    root.style.setProperty('--spring-control', String(spring(0.18, 0.08)))
  }
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (event) => {
    if (event.matches) for (const animation of running) animation.complete()
  })
}

/** 仅对初始位于视口下方的小票在滚入时轻柔落位，避免与首屏切页动画重叠造成闪烁。 */
export function useReceiptReveal(element: Ref<HTMLElement | null>): void {
  let stop: (() => void) | undefined
  let animation: AnimationPlaybackControls | undefined
  onMounted(() => {
    const target = element.value
    if (!target || !canAnimate(target) || typeof IntersectionObserver === 'undefined') return
    const rect = target.getBoundingClientRect()
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0
    if (viewportHeight > 0 && rect.top < viewportHeight * 0.94) return
    stop = inView(target, (el) => {
      if (canAnimate(el)) {
        animation = trackAnimation(
          animate(el, { opacity: [0.68, 1], y: [10, 0] }, { duration: 0.28, ease: receiptEase }),
        )
      }
    }, { margin: '0px 0px -16px 0px' })
  })
  onScopeDispose(() => { stop?.(); stopAnimation(animation) })
}

const amountAnimations = new WeakMap<HTMLElement, AnimationPlaybackControls>()
export const vAmountChange: ObjectDirective<HTMLElement, string | number> = {
  updated(element, binding) {
    if (binding.value === binding.oldValue || !canAnimate(element)) return
    stopAnimation(amountAnimations.get(element))
    amountAnimations.set(element, trackAnimation(animate(
      element,
      { opacity: [0.78, 1], y: [2, 0] },
      { duration: 0.14, ease: receiptEase },
    )))
  },
  beforeUnmount(element) { stopAnimation(amountAnimations.get(element)); amountAnimations.delete(element) },
}

/** 向上越界拖动时施加橡皮筋阻尼，避免硬撞边界的生硬感。 */
export function applySheetRubberBand(delta: number, limit = 26): number {
  if (delta >= 0) return delta
  const abs = -delta
  return -((abs * limit) / (abs + limit * 2.2))
}

/** 超过阈值、或快速向下轻扫才关闭，小幅拖动与取消手势会回弹。 */
export function shouldDismissSheet(
  distance: number,
  elapsed: number,
  height: number,
  velocity = 0,
): boolean {
  if (distance <= 0) return false
  const averageVelocity = distance / Math.max(1, elapsed)
  const peakVelocity = Math.max(averageVelocity, velocity)
  return distance > Math.min(120, height * 0.24) || (distance > 24 && peakVelocity > 0.65)
}
