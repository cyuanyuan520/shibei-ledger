// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const root = process.cwd()
const svg = readFileSync(join(root, 'src/assets/ledger-pattern.svg'), 'utf8')
const css = readFileSync(join(root, 'src/assets/main.css'), 'utf8')
const mark = readFileSync(join(root, 'src/components/AppMark.vue'), 'utf8')

function paths(source: string): string[] {
  return [...source.matchAll(/<path\s+d="([^"]+)"/g)].map((match) => match[1]!)
}

describe('背景纹样', () => {
  test('贝字复用应用标记的几何，两种图形均左低右高', () => {
    const logo = svg.match(/<g id="logo"[\s\S]*?<\/g>/)?.[0] ?? ''
    const shell = svg.match(/<g id="shell"[\s\S]*?<\/g>/)?.[0] ?? ''
    expect(paths(logo)).toEqual(paths(mark))
    expect(logo).toContain('rotate(-45)')
    expect(shell).toContain('rotate(-45 6 6)')
  })

  test('48px 单元中贝壳和贝字错位交替，不再使用圆点替代图案', () => {
    expect(svg).toContain('width="48" height="48" viewBox="0 0 48 48"')
    const placements = [...svg.matchAll(/<use href="([^"]+)" x="([^"]+)" y="([^"]+)"/g)]
      .map((match) => [match[1], match[2], match[3]])
    expect(placements).toEqual([
      ['#shell', '4', '4'], ['#logo', '28', '4'],
      ['#logo', '4', '28'], ['#shell', '28', '28'],
    ])
    expect(svg).not.toContain('<circle')
  })

  test('背景按小单元平铺，固定在内容之下且不拦截点击', () => {
    const background = css.match(/body::before\s*\{([\s\S]*?)\}/)?.[1] ?? ''
    expect(background).toContain("url('./ledger-pattern.svg')")
    expect(background).toContain('background-size: 48px 48px')
    expect(background).toContain('background-repeat: repeat')
    expect(background).toContain('position: fixed')
    expect(background).toContain('pointer-events: none')
    expect(background).toContain('z-index: -1')
    expect(background).toContain('animation: backdrop-flow 3.2s linear infinite paused')
    expect(css).toMatch(/html\[data-updating\] body::before\s*\{\s*animation-play-state:\s*running/)
    expect(css).toContain('to { background-position: 46px -51px, 0 0; }')
    expect(css).toMatch(/prefers-reduced-motion:[\s\S]*?body::before\s*\{\s*animation:\s*none !important/)
    expect(css).not.toContain('desk-motif.svg')
  })

  test('装饰只使用主题墨色且保持低透明度，不含脚本或外部引用', () => {
    const ink = css.match(/--ink:\s*(#[\da-fA-F]{6})/)![1]!.toLowerCase()
    const colors = [...svg.matchAll(/stroke="(#[\da-fA-F]{6})"/g)].map((match) => match[1]!.toLowerCase())
    expect(colors.length).toBeGreaterThan(0)
    expect(new Set(colors)).toEqual(new Set([ink]))
    const opacity = [...svg.matchAll(/stroke-opacity="([\d.]+)"/g)].map((match) => Number(match[1]))
    expect(opacity.length).toBe(4)
    expect(opacity.every((value) => value > 0 && value <= 0.2)).toBe(true)
    expect(svg).not.toMatch(/<script|<foreignObject|<animate|href="https?:/)
  })
})
