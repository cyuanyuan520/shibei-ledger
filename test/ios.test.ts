// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const html = readFileSync('index.html', 'utf8')
const css = readFileSync('src/assets/main.css', 'utf8')
const shell = readFileSync('src/components/AppShell.vue', 'utf8')
const login = readFileSync('src/views/UnlockView.vue', 'utf8')
const note = readFileSync('src/components/TxnSheet.vue', 'utf8')
const pad = readFileSync('src/components/NumberPad.vue', 'utf8')

describe('iOS 视口与手势', () => {
  test('固定应用缩放并保留全屏视口，标签不重复', () => {
    const viewport = html.match(/name="viewport"\s+content="([^"]+)"/)?.[1] ?? ''
    expect(viewport).toContain('initial-scale=1')
    expect(viewport).toContain('minimum-scale=1')
    expect(viewport).toContain('maximum-scale=1')
    expect(viewport).toContain('user-scalable=no')
    expect(viewport).toContain('viewport-fit=cover')
    expect(html.match(/name="viewport"/g)).toHaveLength(1)
    for (const selector of ['html', 'body']) {
      const rule = css.match(new RegExp(`\\b${selector}\\s*\\{([^}]+)\\}`))?.[1] ?? ''
      expect(rule).toContain('touch-action: pan-x pan-y')
    }
    expect(pad).toContain('touch-pan-x touch-pan-y')
  })

  test('触屏上的编辑控件不小于16px，备注直接使用基础字号', () => {
    expect(css).toMatch(/@media \(pointer: coarse\)[\s\S]*?input,[\s\S]*?textarea,[\s\S]*?select\s*\{\s*font-size:\s*max\(1rem, 16px\)/)
    const input = note.match(/<input[\s\S]*?aria-label="备注"[\s\S]*?\/>/)?.[0] ?? ''
    expect(input).toContain('text-base')
    expect(input).not.toContain('text-[0.875rem]')
  })
})

describe('iOS 主屏幕应用安全区', () => {
  test('使用透明覆盖状态栏的模式，而非占用独立区域的default模式', () => {
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"')
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style" content="black-translucent"')
    expect(html.match(/name="apple-mobile-web-app-status-bar-style"/g)).toHaveLength(1)
  })

  test('首屏、登录和主应用保护顶部与两侧，背景仍可延伸到屏幕边缘', () => {
    for (const source of [html, shell, login]) {
      for (const edge of ['top', 'left', 'right']) expect(source).toContain(`env(safe-area-inset-${edge}`)
    }
    const background = css.match(/body::before\s*\{([^}]+)\}/)?.[1] ?? ''
    expect(background).toContain('inset: 0')
    expect(background).toContain('position: fixed')
    expect(html).toContain('box-sizing: border-box')
    expect(css).toContain('100dvh - env(safe-area-inset-top) - 5rem')
  })
})
