// @vitest-environment node
// 验证主题、首屏与图标中的重复颜色和尺寸保持一致。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PWA_MANIFEST } from '../pwa-manifest.ts'

const ROOT = process.cwd()

function readCss(): string {
  return readFileSync(join(ROOT, 'src', 'assets', 'main.css'), 'utf8')
}

/** 从 --name: #rrggbb; 里取出颜色，统一成小写 */
function cssColor(css: string, name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!match) throw new Error(`main.css 里找不到 --${name}`)
  return match[1]!.toLowerCase()
}

describe('PWA manifest 与视觉体系不能漂移', () => {
  it('安装名称在 manifest、主屏幕短名与 iOS 标签中统一为拾贝记账', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const appleTitle = html.match(/name="apple-mobile-web-app-title"\s+content="([^"]+)"/)?.[1]
    expect(PWA_MANIFEST.name).toBe('拾贝记账')
    expect(PWA_MANIFEST.short_name).toBe(PWA_MANIFEST.name)
    expect(appleTitle).toBe(PWA_MANIFEST.name)
    expect(html.match(/name="apple-mobile-web-app-title"/g)).toHaveLength(1)
  })

  it('启动画面底色 = 台面色（--counter）', () => {
    const counter = cssColor(readCss(), 'counter')
    expect(PWA_MANIFEST.background_color?.toLowerCase()).toBe(counter)
  })

  it('状态栏配色 = 台面色', () => {
    const counter = cssColor(readCss(), 'counter')
    expect(PWA_MANIFEST.theme_color?.toLowerCase()).toBe(counter)
  })

  it('index.html 里的 theme-color 也要跟着（否则手机上状态栏是另一个颜色）', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const meta = html.match(/<meta\s+name="theme-color"\s+content="(#[0-9a-fA-F]{6})"/)
    expect(meta, 'index.html 里没有 theme-color meta').not.toBeNull()
    expect(meta![1]!.toLowerCase()).toBe(PWA_MANIFEST.theme_color?.toLowerCase())
  })
})

/** 首屏内联样式须与主题颜色、撕边尺寸一致。 */
describe('首屏占位不能与主题漂移', () => {
  const readBoot = () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const style = html.match(/<style>([\s\S]*?)<\/style>/)
    if (!style) throw new Error('index.html 里找不到内联 style')
    // 剥离注释，仅检查实际样式声明。
    return style[1]!.replace(/\/\*[\s\S]*?\*\//g, '')
  }

  // 首屏颜色只能使用主题纸色与墨色。
  it('首屏只用令牌色（纸与墨），不自己发明近似值', () => {
    const boot = readBoot()
    const css = readCss()
    const allowed = new Set([cssColor(css, 'ink'), cssColor(css, 'paper')])
    const used = [...boot.matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0].toLowerCase())

    expect(used.length, '首屏里应当有颜色').toBeGreaterThan(0)
    for (const hex of used) {
      expect(allowed.has(hex), `首屏里的 ${hex} 既不是 --ink 也不是 --paper`).toBe(true)
    }
    expect(used, '首屏得真的画出纸来').toContain(cssColor(css, 'paper'))
  })

  it('首屏的齿尺寸 = main.css 的 --tooth-w / --tooth-h', () => {
    const css = readCss()
    const boot = readBoot()
    const grab = (source: string, name: string) => {
      const m = source.match(new RegExp(`--${name}:\\s*(\\d+px)`))
      if (!m) throw new Error(`找不到 --${name}`)
      return m[1]
    }

    expect(grab(boot, 'tooth-w')).toBe(grab(css, 'tooth-w'))
    expect(grab(boot, 'tooth-h')).toBe(grab(css, 'tooth-h'))
  })

  // 首屏保持透明，不覆盖 body 背景图层。
  it('首屏不自己画底色，而是继承 body', () => {
    const boot = readBoot()
    const block = boot.match(/\.boot\s*\{([^}]*)\}/)
    expect(block, '找不到 .boot 规则').not.toBeNull()
    expect(
      block![1],
      '.boot 不该声明 background —— 它会盖住 body::before 上的环境层',
    ).not.toMatch(/background/)
  })

  // 组件库 background 须映射到纸色。
  it('--background 指向 --paper，不是 --counter', () => {
    const css = readCss()
    const value = css.match(/--background:\s*([^;]+);/)
    expect(value, 'main.css 里找不到 --background').not.toBeNull()
    expect(value![1]!.trim()).toBe('var(--paper)')
  })
})

/** SVG 与生成脚本中的颜色须与主题一致。 */
describe('图标色值与主题一致', () => {
  it('gen-icons.mjs 的 INK = --ink', () => {
    const source = readFileSync(join(ROOT, 'scripts', 'gen-icons.mjs'), 'utf8')
    const match = source.match(/const INK = '(#[0-9a-fA-F]{6})'/)
    expect(match, 'gen-icons.mjs 里找不到 const INK').not.toBeNull()
    expect(match![1]!.toLowerCase()).toBe(cssColor(readCss(), 'ink'))
  })

  it('icon.svg 与 favicon.svg 只用墨色或纸色', () => {
    const css = readCss()
    const allowed = new Set([cssColor(css, 'ink'), cssColor(css, 'paper')])

    for (const file of ['icon.svg', 'favicon.svg']) {
      const svg = readFileSync(join(ROOT, 'public', file), 'utf8')
      const used = [...svg.matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0].toLowerCase())
      expect(used.length, `${file} 里一个颜色也没有？`).toBeGreaterThan(0)
      for (const hex of used) {
        expect(allowed.has(hex), `${file} 里的 ${hex} 既不是 --ink 也不是 --paper`).toBe(true)
      }
    }
  })
})

describe('颜色：墨与台面严格中性，纸允许微暖', () => {
  // 墨与背景灰严格中性，纸色与细线允许有限暖色。
  const INK_VARS = ['ink', 'ink-soft', 'ink-faint', 'perf', 'counter']
  const PAPER_VARS = ['paper', 'paper-sunk', 'rule', 'rule-soft']

  /** 允许的最大暖度。9/255 约 3.5% —— 眼睛能看出是纸，说不出是黄色。 */
  const MAX_WARMTH = 9

  function channels(hex: string): [number, number, number] {
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ]
  }

  it('墨与台面：R = G = B，不能带任何色相', () => {
    const css = readCss()
    const offenders: string[] = []

    for (const name of INK_VARS) {
      const hex = cssColor(css, name)
      const [r, g, b] = channels(hex)
      if (r !== g || g !== b) offenders.push(`--${name} ${hex}`)
    }

    expect(offenders, `这些是墨/台面色，必须中性：${offenders.join(' ')}`).toEqual([])
  })

  it('纸：允许微暖，但必须向暖（R > B）且不超过 9/255', () => {
    const css = readCss()
    const problems: string[] = []

    for (const name of PAPER_VARS) {
      const hex = cssColor(css, name)
      const [r, , b] = channels(hex)
      const warmth = Math.max(...channels(hex)) - Math.min(...channels(hex))

      // 偏冷（B > R）就成了冷灰，那不是纸
      if (r < b) problems.push(`--${name} ${hex} 偏冷`)
      if (warmth > MAX_WARMTH) problems.push(`--${name} ${hex} 暖过头（${warmth}/255）`)
    }

    expect(problems, problems.join('；')).toEqual([])
  })

  it('两条规矩合起来：任何色值不能既不是中性、又超过暖度上限', () => {
    const css = readCss()
    // 只看变量定义里的色值 —— 注释里引用的历史值不算
    const defined = [...css.matchAll(/--[a-z-]+:\s*(#[0-9a-fA-F]{6})/g)].map((m) =>
      m[1]!.toLowerCase(),
    )
    expect(defined.length).toBeGreaterThan(8)

    const offenders = defined.filter((hex) => {
      const [r, g, b] = channels(hex)
      const neutral = r === g && g === b
      const warmth = Math.max(r, g, b) - Math.min(r, g, b)
      return !neutral && warmth > MAX_WARMTH
    })

    expect(offenders, `这些颜色既不中性又暖过头：${offenders.join(' ')}`).toEqual([])
  })
})

/** 沉浸式状态栏与安全区边距须成对配置，避免遮挡或重复留白。 */
describe('iOS 沉浸式：状态栏归内容或归系统，两个值必须成对', () => {
  it('要沉浸式，就同时要有 safe-area 上边距（首屏与应用两边都要）', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const shell = readFileSync(join(ROOT, 'src', 'components', 'AppShell.vue'), 'utf8')
    // readBoot 在那个 describe 的内部作用域，这里就地取一次
    const bootRaw = (html.match(/<style>([\s\S]*?)<\/style>/) ?? [])[1] ?? ''
    expect(bootRaw, 'index.html 里找不到内联 style').not.toBe('')
    // 剥离注释，避免将说明中的安全区变量当作实际配置。
    const boot = bootRaw.replace(/\/\*[\s\S]*?\*\//g, '')

    const style = html.match(/name="apple-mobile-web-app-status-bar-style"\s+content="([^"]+)"/)
    expect(style, '找不到状态栏样式声明').not.toBeNull()

    if (style![1] === 'black-translucent') {
      expect(shell, '沉浸式下 AppShell 必须自己让出状态栏高度').toContain(
        'pt-[env(safe-area-inset-top)]',
      )
      expect(boot, '首屏与应用必须使用同一顶部安全区，避免挂载时跳动').toMatch(
        /env\(safe-area-inset-top(?:,\s*0px)?\)/,
      )
    } else {
      expect(shell, '非沉浸式下系统已经让过位了，这里不该再让一次').not.toContain(
        'pt-[env(safe-area-inset-top)]',
      )
    }
  })

  it('viewport-fit=cover —— 没有它 env(safe-area-inset-*) 全是 0', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const vp = html.match(/name="viewport"[^>]*content="([^"]+)"/)
    expect(vp, '找不到 viewport').not.toBeNull()
    expect(vp![1], '没有 viewport-fit=cover，safe-area 变量永远是 0').toContain(
      'viewport-fit=cover',
    )
  })
})
