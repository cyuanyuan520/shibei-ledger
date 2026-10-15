/** 统一运动参数。金额始终即时更新，动画只作用于呈现。 */
import { animate, inView, spring, type AnimationPlaybackControls } from 'motion'
import { onMounted, onScopeDispose, type ObjectDirective, type Ref } from 'vue'

export const motionSpring = { type: 'spring', visualDuration: 0.32, bounce: 0.08 } as const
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
    root.style.setProperty('--spring-panel', String(spring(0.32, 0.08)))
    root.style.setProperty('--spring-page', String(spring(0.28, 0)))
    root.style.setProperty('--spring-control', String(spring(0.22, 0.12)))
  }
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (event) => {
    if (event.matches) for (const animation of running) animation.complete()
  })
}

/** 小票首次进入视口时轻轻落位。未执行 JS 或观察器时内容仍可见。 */
export function useReceiptReveal(element: Ref<HTMLElement | null>): void {
  let stop: (() => void) | undefined
  let animation: AnimationPlaybackControls | undefined
  onMounted(() => {
    if (!element.value || !canAnimate(element.value) || typeof IntersectionObserver === 'undefined') return
    stop = inView(element.value, (target) => {
      if (canAnimate(target)) animation = trackAnimation(animate(target, { opacity: [0.4, 1], y: [12, 0] }, motionSpring))
    }, { margin: '0px 0px -12px 0px' })
  })
  onScopeDispose(() => { stop?.(); stopAnimation(animation) })
}

const amountAnimations = new WeakMap<HTMLElement, AnimationPlaybackControls>()
export const vAmountChange: ObjectDirective<HTMLElement, string | number> = {
  updated(element, binding) {
    if (binding.value === binding.oldValue || !canAnimate(element)) return
    stopAnimation(amountAnimations.get(element))
    amountAnimations.set(element, trackAnimation(animate(element,
      { opacity: [0.55, 1], y: [3, 0] }, { duration: 0.18, ease: 'easeOut' })))
  },
  beforeUnmount(element) { stopAnimation(amountAnimations.get(element)); amountAnimations.delete(element) },
}

/** 超过阈值或快速向下轻扫才关闭，小幅拖动与取消手势会回弹。 */
export function shouldDismissSheet(distance: number, elapsed: number, height: number): boolean {
  return distance > Math.min(120, height * 0.24) || (distance > 24 && distance / Math.max(1, elapsed) > 0.65)
}
