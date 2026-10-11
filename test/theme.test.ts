// @vitest-environment node
//
// 只读文件，不需要 DOM。
//
// ★ 为什么需要这样一条测试
//
// PWA manifest 是**构建期产物**，运行时拿不到 CSS 变量，所以它的颜色
// 只能是把 main.css 里的值抄一份。而抄写会漂：视觉重做时 main.css 的
// 台面色从 #EFEDE7 变成了 #E8E8E8，manifest 没跟着改。
//
// 漂移的症状是「启动时闪一下别的颜色」—— 几乎没有人会把这个当成 bug 报上来，
// 所以它可以一直错着。而它错着的代价是：用户对「这个应用做得很细」的印象
// 就是在这些地方一点点丢掉的。
//
// 这类「同一个概念有两处实现」的问题，唯一的解法是让测试盯着它们相等。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PWA_MANIFEST } from '../pwa-manifest.ts'

const ROOT = process.cwd()

function readCss(): string {
  return readFileSync(join(ROOT, 'src', 'assets', 'main.css'), 'utf8')
}

/** 从 `--name: #rrggbb;` 里取出颜色，统一成小写 */
function cssColor(css: string, name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!match) throw new Error(`main.css 里找不到 --${name}`)
  return match[1]!.toLowerCase()
}

describe('PWA manifest 与视觉体系不能漂移', () => {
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

describe('颜色：墨与台面严格中性，纸允许微暖', () => {
  /**
   * 这两条不是审美偏好，是「热敏打印」这件事的物理后果。
   *
   *   墨 = 烧出来的碳 → 严格中性，R = G = B 逐通道相等
   *   纸 = 真实的纸 → 微暖，但不能暖到变成米黄色
   *
   * ★ 这条测试的第一版写的是「所有颜色都必须是灰阶」，而它立刻红了 ——
   *   因为 paper / paper-sunk / rule / rule-soft 本来就是刻意的暖白。
   *   那个断言错在把「墨」的规则当成了整个体系的规则。
   *   这也说明了一件事：一个太宽的断言会把正确的设计报成错误。
   */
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
