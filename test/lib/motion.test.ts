// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { applySheetRubberBand, canAnimate, shouldDismissSheet } from '@/lib/motion'

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

test('短拖动回弹，足够距离或快速下滑关闭面板', () => {
  expect(shouldDismissSheet(20, 10, 600)).toBe(false)
  expect(shouldDismissSheet(50, 500, 600)).toBe(false)
  expect(shouldDismissSheet(125, 1000, 600)).toBe(true)
  expect(shouldDismissSheet(40, 40, 600)).toBe(true)
  expect(shouldDismissSheet(80, 1000, 300)).toBe(true)
  expect(shouldDismissSheet(0, 0, 600)).toBe(false)
  // 慢拖后快速轻扫可关闭，反向拖动不会误关
  expect(shouldDismissSheet(36, 900, 600, 0.9)).toBe(true)
  expect(shouldDismissSheet(-40, 30, 600, -1.2)).toBe(false)
})

test('向上越界拖动施加橡皮筋阻尼，向下保持 1:1 跟手', () => {
  expect(applySheetRubberBand(0)).toBe(0)
  expect(applySheetRubberBand(48)).toBe(48)
  const pulledUp = applySheetRubberBand(-120, 26)
  expect(pulledUp).toBeLessThan(0)
  expect(pulledUp).toBeGreaterThan(-26)
  expect(applySheetRubberBand(-240, 26)).toBeLessThan(pulledUp)
})

test('减少动态效果和缺少动画 API 时直接显示内容', () => {
  const element = document.createElement('div')
  document.body.appendChild(element)
  Object.defineProperty(element, 'animate', { configurable: true, value: vi.fn() })
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
  expect(canAnimate(element)).toBe(false)
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList)
  expect(canAnimate(element)).toBe(true)
  Object.defineProperty(element, 'animate', { value: undefined })
  expect(canAnimate(element)).toBe(false)
})
