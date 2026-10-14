// @vitest-environment node
import { readFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { describe, expect, test } from 'vitest'

const css = readFileSync('src/assets/main.css', 'utf8')
const html = readFileSync('index.html', 'utf8')
const paper = css.match(/--paper:\s*(#[\da-f]{6})/i)![1]!

function tooth(side: 'top' | 'bottom'): string {
  return readFileSync(`public/receipt-tooth-${side}.svg`, 'utf8')
}

function rule(source: string, selector: string): string {
  const start = source.lastIndexOf(`${selector} {`)
  expect(start, `缺少 ${selector}`).toBeGreaterThanOrEqual(0)
  return source.slice(start, source.indexOf('}', start) + 1)
}

describe('小票撕边', () => {
  test('上下三角直接绘制纸色，不依赖圆锥渐变遮罩', () => {
    for (const side of ['top', 'bottom'] as const) {
      const svg = tooth(side)
      expect(svg).toContain('viewBox="0 0 10 5"')
      expect(svg).toContain(`fill="${paper}"`)
      const main = rule(css, side === 'top' ? '.tear-t::before' : '.tear-b::after')
      const boot = rule(html, `.boot__paper::${side === 'top' ? 'before' : 'after'}`)
      for (const block of [main, boot]) {
        expect(block).toContain(`url('/receipt-tooth-${side}.svg')`)
        expect(block).not.toContain('mask-')
      }
      expect(main).toContain('background-size: var(--tooth-w) var(--tooth-h)')
      expect(main).toContain('background-repeat: repeat-x')
      expect(main).toContain('background-position: 0 0')
    }
    const sheet = rule(css, "[data-slot='sheet-content'][data-side='bottom']::before")
    expect(sheet).toContain("url('/receipt-tooth-top.svg')")
    expect(sheet).not.toContain('mask-')
    expect(rule(css, '.tear-t::before')).toContain('bottom: 100%')
    expect(rule(css, '.tear-b::after')).toContain('top: 100%')
  })

  test('1、2、3倍像素密度下齿尖收窄，齿缝透明，上下轮廓对称', () => {
    for (const scale of [1, 2, 3]) {
      const render = (side: 'top' | 'bottom') => new Resvg(tooth(side), {
        fitTo: { mode: 'zoom', value: scale },
        font: { loadSystemFonts: false },
      }).render()
      const top = render('top')
      const bottom = render('bottom')
      expect(top.width).toBe(10 * scale)
      expect(top.height).toBe(5 * scale)
      expect(bottom.width).toBe(top.width)
      expect(bottom.height).toBe(top.height)
      const coverage: number[] = []
      for (let y = 0; y < top.height; y++) {
        let alpha = 0
        for (let x = 0; x < top.width; x++) {
          const index = (y * top.width + x) * 4 + 3
          const mirror = ((top.height - 1 - y) * bottom.width + x) * 4 + 3
          const value = top.pixels[index]!
          expect(Math.abs(value - bottom.pixels[mirror]!)).toBeLessThanOrEqual(1)
          alpha += value / 255
        }
        coverage.push(alpha)
      }
      expect(top.pixels[3]).toBe(0)
      expect(top.pixels[(top.width - 1) * 4 + 3]).toBe(0)
      expect(coverage[0]).toBeGreaterThan(0)
      expect(coverage[0]).toBeLessThanOrEqual(2)
      for (let y = 1; y < coverage.length; y++) {
        expect(coverage[y]).toBeGreaterThan(coverage[y - 1]!)
      }
      expect(coverage.at(-1)).toBeGreaterThan(top.width - 2)
    }
  })
})
