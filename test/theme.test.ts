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

/**
 * 首屏那一段内联样式里的重复值。
 *
 * ★ 这一段是被漏掉的那一块。
 *
 * `8f40db5` 的提交信息里写着「加了首屏占位的守卫」，而实际守住的只有
 * theme-color 一处 meta。把 `.boot` 里的值故意改坏再跑全部 142 项测试：
 *
 *   background: #e8e8e8 → #e0e0e0   全绿
 *   --tooth-h: 5px → 8px             全绿
 *   纸色 #fcfaf6 → #ffffff             全绿
 *   （对照：改 manifest 的 theme_color → 2 条红）
 *
 * 而首屏是**用户见的第一个画面**，它的重复值又是最容易漂的一处
 * （#EFEDE7 → #E8E8E8 已经漂过一次）。
 */
describe('首屏占位不能与主题漂移', () => {
  const readBoot = () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const style = html.match(/<style>([\s\S]*?)<\/style>/)
    if (!style) throw new Error('index.html 里找不到内联 style')
    /*
     * ★ 先剥掉注释再扫。
     *
     * 第一版没剥，于是扫到了我自己写的解释：「它原先写着 background: #e8e8e8」——
     * **一段说明历史值为什么被删掉的注释，把这个测试弄红了。**
     *
     * 这和之前那次「朴素的字符串替换命中了引用同一段代码的注释」是同一个形状：
     * 只要扫描器分不清「代码」与「关于代码的文字」，它就会把正确的东西报成错的。
     */
    return style[1]!.replace(/\/\*[\s\S]*?\*\//g, '')
  }

  /**
   * ★ 这条断言的第一版是错的：我写成「首屏里的色值必须都等于 --paper」。
   *
   * 而首屏是一张票据：**它本来就要同时用纸色和墨色**（纸底 + 黑色标题）。
   * 一个太窄的断言和太宽的断言一样会把对的东西说成错的 ——
   * 太宽的那次在下面「墨与台面严格中性」里已经踩过一次。
   *
   * 真正要守的是：**首屏的色值必须全部来自令牌集**（不能自己发明一个近似值，
   * 而那个正是它犯过的错：纸写成 #EFEDE7 的那个年代）。
   */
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

  /**
   * ★ 首屏不能自己画底色。
   *
   * 它原先写 `background: #e8e8e8` —— 也就是台面的颜色，看起来「一致」。
   * 但台面不是一种颜色，是**颜色加六层纹理**（点阵、颗粒、主光、暗角）。
   * 一块平色盖在环境层上面，用户就会在「加载完了」那一瞬看到材质突变。
   *
   * 去掉之后它继承 body 的台面色与环境层 —— 首屏**就是**真正的台面，
   * 不需要把六层再拄一份（拄一份就是又造出五处可能漂的值）。
   */
  it('首屏不自己画底色，而是继承 body', () => {
    const boot = readBoot()
    const block = boot.match(/\.boot\s*\{([^}]*)\}/)
    expect(block, '找不到 .boot 规则').not.toBeNull()
    expect(
      block![1],
      '.boot 不该声明 background —— 它会盖住 body::before 上的环境层',
    ).not.toMatch(/background/)
  })

  /**
   * ★ 不变式：--background 必须等于 --paper，不是 --counter。
   *
   * shadcn 的组件用 `bg-background` 表示「它们渲染在**哪张纸**上」，
   * 所以这个值指向纸。曾经它是 --counter（那是一次真实的 P0：
   * 所有组件的底色比票面深了一档，而 #E8E8E8 与 #FCFAF6 肉眼分不出）。
   *
   * 把 main.css 里这一行改成 --counter，142 项测试**全绿** —— 没有任何钉子。
   */
  it('--background 指向 --paper，不是 --counter', () => {
    const css = readCss()
    const value = css.match(/--background:\s*([^;]+);/)
    expect(value, 'main.css 里找不到 --background').not.toBeNull()
    expect(value![1]!.trim()).toBe('var(--paper)')
  })
})

/**
 * 图标。
 *
 * ★ 这是第五处「同一个概念两处实现」。
 *
 * 图标是应用的脸（主屏、标签页、安装弹窗），而它的色值写在三个地方：
 * `scripts/gen-icons.mjs` 的 INK、`public/icon.svg`、`public/favicon.svg`。
 * 实测它们全部停在视觉重做**之前**的值：
 *
 *   底  rgb(26,29,28) = #1A1D1C（而 --ink 是 #0A0A0A，而且 R≠G≠B）
 *   主体 rgb(239,237,231) = #EFEDE7（正是注释里写明「已换成 #E8E8E8」的旧值）
 *
 * 而 gen-icons.mjs 的注释当时写着「与 --ink 一致」。
 */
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

/**
 * ★ iOS 沉浸式：顶部那块屏幕归谁。
 *
 * 这两个值必须**成对**，改一个不改另一个就是坏的：
 *
 *   badge-style = default            → 系统画一条不透明的状态栏，
 *                                      内容从它下面开始（看上出「对」，
 *                                      因为颜色跟着 theme-color，
 *                                      但纹理断在那里，读起来像被裁成方形）
 *   badge-style = black-translucent  → 布局视口覆盖整屏，纹理铺到最上沿
 *                                      ★ 但系统不再让位，内容必须自己让
 *
 * 所以：要沉浸式，就得同时有 AppShell 的 safe-area padding；
 * 反过来，若哪天退回 default，那个 padding 会变成多余的 47px 空白。
 *
 * 守它是因为**两个值彼此不相干，而后果只在真机上看得见** ——
 * 我这一轮就是在模拟器里反复看都没发现顶部缺了一块。
 */
describe('iOS 沉浸式：状态栏归内容或归系统，两个值必须成对', () => {
  it('要沉浸式，就同时要有 safe-area 上边距（首屏与应用两边都要）', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
    const shell = readFileSync(join(ROOT, 'src', 'components', 'AppShell.vue'), 'utf8')
    // readBoot 在那个 describe 的内部作用域，这里就地取一次
    const bootRaw = (html.match(/<style>([\s\S]*?)<\/style>/) ?? [])[1] ?? ''
    expect(bootRaw, 'index.html 里找不到内联 style').not.toBe('')
    /*
     * ★ 先剥注释再断言 —— 今天第四次踩这个坑了。
     *
     * 上面那段解释里我自己引用了两次 `env(safe-area-inset-top)`：
     * 于是把真正的 padding 声明删掉，注释还留着，这条断言照样是绿的。
     * 我第一次跑反向验证它就**没有红**，才发现。
     *
     * readBoot 早就是因为同一个原因才剥注释的，而我新写的这条忘了。
     */
    const boot = bootRaw.replace(/\/\*[\s\S]*?\*\//g, '')

    const style = html.match(/name="apple-mobile-web-app-status-bar-style"\s+content="([^"]+)"/)
    expect(style, '找不到状态栏样式声明').not.toBeNull()

    if (style![1] === 'black-translucent') {
      expect(shell, '沉浸式下 AppShell 必须自己让出状态栏高度').toContain(
        'pt-[env(safe-area-inset-top)]',
      )
      expect(boot, '沉浸式下首屏也得让 —— 不然挂载时会往下跳 47px').toContain(
        'env(safe-area-inset-top)',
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
