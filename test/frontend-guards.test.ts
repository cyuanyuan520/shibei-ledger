// @vitest-environment node
// 静态源码检查仅使用 Node 环境。

/** 检查响应式、主题与无障碍的特定源码约束，不替代运行时测试。 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { test } from 'vitest'

/** Vitest 转换模块 URL，测试根路径由项目 cwd 确定。 */
const SRC = path.resolve(process.cwd(), 'src')

// 扫描目录必须存在，避免空扫描误判成功。
if (!existsSync(SRC)) {
  throw new Error(`找不到 src 目录（${SRC}）。这条守卫会静默失效，所以直接失败。`)
}

/** 递归收集 src 下的所有 .vue 文件 */
function walk(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) found.push(...walk(full))
    else if (entry.endsWith('.vue')) found.push(full)
  }
  return found
}

/** 匹配 script setup 顶层属性快照与解构。 */
interface SnapshotPattern {
  /** 报错文案里用的名字 */
  label: string
  source: string
}

/** 一条命中：行号 + 是哪种写法 + 原文片段（给修的人定位用） */
interface PropSnapshot {
  line: number
  name: string
  text: string
}

const SNAPSHOT_PATTERNS: SnapshotPattern[] = [
  {
    label: '把 props 解构成常量',
    // 允许跨行：const {\n  group,\n} = props
    source: '^(?:const|let|var)\\s*\\{[\\s\\S]{0,300}?\\}\\s*=\\s*props\\b',
  },
  {
    label: '把 props 的属性取成常量',
    // props. / props?. / props[ 都算 —— 三种都是「当场取一个值存下来」
    source: '^(?:const|let|var)\\s+[\\w$]+\\s*=\\s*props\\s*(?:\\?\\.|\\.|\\[)',
  },
]

/** 剥掉块注释与整行的行内注释，避开「注释里引用了同一段代码」 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => '\n'.repeat(block.split('\n').length - 1))
    .split('\n')
    .map((line) => (/^\s*(\/\/|\*)/.test(line) ? '' : line))
    .join('\n')
}

function findPropSnapshots(source: string): PropSnapshot[] {
  const stripped = stripComments(source)
  const hits: PropSnapshot[] = []

  for (const pattern of SNAPSHOT_PATTERNS) {
    for (const match of stripped.matchAll(new RegExp(pattern.source, 'gm'))) {
      const start = match.index ?? 0
      hits.push({
        line: stripped.slice(0, start).split('\n').length,
        name: pattern.label,
        text: match[0].replace(/\s+/g, ' ').slice(0, 60),
      })
    }
  }

  return hits.sort((a, b) => a.line - b.line)
}

test('不得把 props 解构成常量（组件复用时它会停在旧值上）', () => {
  const offenders: string[] = []

  for (const file of walk(SRC)) {
    if (file.includes(`${path.sep}components${path.sep}ui${path.sep}`)) continue // shadcn 拉来的，不归我们管
    const source = readFileSync(file, 'utf8')
    const script = source.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? ''
    for (const hit of findPropSnapshots(script)) {
      offenders.push(
        `${path.relative(path.resolve(SRC, '..'), file)}:${hit.line}  [${hit.name}] ${hit.text}`,
      )
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `\n发现 props 快照（组件被复用时它们会停在旧值上）：\n  ${offenders.join('\n  ')}\n\n` +
      '这几行在组件被复用时不会更新。改成 computed：\n' +
      '  const 名字 = computed(() => props.xxx.yyy)\n' +
      '或者干脆在模板里直接写 props 的路径（模板是每次渲染重新求值的）。\n' +
      '解构也一样危险（`const { x } = props`）：想给局部起个短名字就用 computed 包一层。\n' +
      '详见本文件顶部的说明。\n',
  )
})

test('守卫本身有效：空样本通过，典型样本报错', () => {
  // 用正反样本验证匹配规则。
  assert.deepEqual(findPropSnapshots('const a = computed(() => props.x)\n'), [])
  assert.deepEqual(findPropSnapshots('  const a = props.x\n'), [], '缩进的不该报（在回调体内是安全的）')

  // 取属性：三种写法都是「当场取一个值存下来」
  assert.equal(findPropSnapshots('const a = props.x.y\n').length, 1)
  assert.equal(findPropSnapshots('const a = props.x\n').length, 1)
  assert.equal(findPropSnapshots('const a = props.x?.y\n').length, 1, '可选链')
  assert.equal(findPropSnapshots(`const a = props['x']\n`).length, 1, '下标')

  // 解构：最常被写出来的形式
  assert.equal(findPropSnapshots('const { a } = props\n').length, 1, '单行解构')
  assert.equal(findPropSnapshots('const { a, b } = props.group\n').length, 1)
  assert.equal(
    findPropSnapshots('const {\n  a,\n  b,\n} = props\n').length,
    1,
    '多行解构',
  )

  // 注释中的代码示例不参与检查。
  assert.deepEqual(findPropSnapshots('// const a = props.x\n'), [])
  assert.deepEqual(findPropSnapshots('/* const { a } = props */\n'), [])
  assert.deepEqual(findPropSnapshots(' * const a = props.x\n'), [])
})

test('守卫能报到行号（不然修的人不知道去哪找）', () => {
  const hits = findPropSnapshots('const ok = 1\nconst bad = props.x\n')
  assert.equal(hits.length, 1)
  assert.equal(hits[0]!.line, 2)
  assert.equal(hits[0]!.name, '把 props 的属性取成常量')
})

test('守卫扫到了真实的文件（防止目录推导错导致空转）', () => {
  const files = walk(SRC)
  assert.ok(files.length > 20, `只扫到 ${files.length} 个 .vue 文件，目录推导大概有问题`)
  assert.ok(
    files.some((f) => f.endsWith(`${path.sep}DayReceipt.vue`)),
    '连 DayReceipt.vue 都没扫到，说明 scan 的根目录不对',
  )
})

/** 黑底白字合计仅用于结余。 */
test('反白块（variant="reverse"）只能用来标结余', () => {
  const files = walk(SRC)
  const offenders: string[] = []
  let uses = 0

  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (!line.includes('variant="reverse"')) return
      uses += 1
      // 属性可能换行，检查前后各六行。
      const nearby = lines.slice(Math.max(0, i - 6), i + 7).join('\n')
      if (!nearby.includes('label="结余"')) {
        offenders.push(`${path.relative(SRC, file)}:${i + 1}`)
      }
    })
  }

  assert.ok(uses > 0, '一个都没扫到 —— 这个守卫在空转，它没在守任何东西')
  assert.deepEqual(
    offenders,
    [],
    `这些地方把反白块用在结余以外的语义上：${offenders.join(', ')}`,
  )
})

test('底部导航的当前页状态不能挂在 exact-active-class 上', () => {
  // 使用 aria-current 属性样式，避免工具类受输出顺序影响。
  const raw = readFileSync(path.join(SRC, 'components/AppNav.vue'), 'utf8')

  assert.ok(raw.includes('主导航'), 'AppNav.vue 没读对，这条守卫在空转')

  // 检查源码前剥离说明注释。
  const code = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\/.*$/gm, '')

  assert.ok(
    !code.includes('exact-active-class'),
    'AppNav 又用回 exact-active-class，它补的类会被静态类按输出顺序压掉',
  )
  assert.ok(
    code.includes('aria-current=page'),
    'AppNav 的当前页样式没有挂在 aria-current 上，高亮会失效',
  )
  assert.ok(code.includes('<template>'), '剥注释剥过头了，连模板都删掉了')
})

test('读 ledger 数据的视图必须自己调用 ensure()', () => {
  // 账户与分类须主动 ensure，修订号不依赖数据加载。
  const NEEDS = /ledger\.(netWorthCents|accounts|tree|categories)\b/
  // 只看 views。组件（各类 sheet、选择器）总是从已经 ensure() 过的页面里
  // 打开，要求它们各自再调一次是多余的，而且会把正确的设计报成违规。
  const files = readdirSync(path.join(SRC, 'views'))
    .filter((f) => f.endsWith('.vue'))
    .map((f) => path.join(SRC, 'views', f))

  const offenders: string[] = []
  let scanned = 0

  for (const file of files) {
    const raw = readFileSync(file, 'utf8')
    const code = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    if (!code.includes('useLedgerStore()')) continue
    scanned++
    if (NEEDS.test(code) && !code.includes('ledger.ensure(')) {
      offenders.push(path.relative(SRC, file))
    }
  }

  assert.ok(scanned > 0, '一个视图都没扫到，这条守卫在空转')
  assert.deepEqual(
    offenders,
    [],
    `这些文件读了 ledger 的数据却没调用 ensure()，数据会停在初值：${offenders.join(', ')}`,
  )
})

test('记一笔的提示行不能随输入开关', () => {
  // 提示仅表达字段未直接展示的限制，避免随金额输入改变面板高度。
  const src = readFileSync(path.join(SRC, 'components/TxnSheet.vue'), 'utf8')
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\/.*$/gm, '')

  assert.ok(code.includes('blockedReason'), 'TxnSheet 没读对，这条守卫在空转')

  // 按行取到闭合的 }) 为止。用固定长度切片会越过这个 computed 本身，
  // 把后面别处对 amountCents 的正常引用也算进来。
  const lines = code.split('\n')
  const from = lines.findIndex((l) => l.includes('const blockedReason'))
  assert.ok(from >= 0, '没找到 blockedReason 的定义')
  const to = lines.findIndex((l, i) => i > from && l.trim() === '})')
  assert.ok(to > from, '没找到 blockedReason 的结尾')
  const body = lines.slice(from, to + 1).join('\n')
  for (const field of ['amountCents', 'categoryPath']) {
    assert.ok(
      !body.includes(field),
      `blockedReason 又去看 ${field} 了 —— 提示行会随输入开关，面板会跳`,
    )
  }
})

test('备注输入框自己决定焦点样式，不用全局那圈描边', () => {
  // 备注使用自身的下划线焦点样式，不能移除可见焦点。
  const src = readFileSync(path.join(SRC, 'components/TxnSheet.vue'), 'utf8')
  const lines = src.split('\n')

  const at = lines.findIndex((l) => l.includes('aria-label="备注"'))
  assert.ok(at >= 0, '没找到备注输入框，这条守卫在空转')

  // 属性可能换行，向前后各看 6 行
  const block = lines.slice(Math.max(0, at - 6), at + 7).join('\n')

  assert.ok(
    block.includes('focus-visible:outline-none'),
    '备注框没关掉全局描边，聚焦时会出现一个纯黑矩形',
  )
  assert.ok(
    block.includes('focus-visible:shadow-[inset_0_-2px_0_var(--ink)]'),
    '备注框没有自己的焦点下划线，键盘用户看不出焦点在哪',
  )
})

test('各页的页标题用同一个尺度', () => {
  // 可见页标题共享字号与样式，读屏专用标题除外。
  const TITLE = 'font-mono text-[0.9375rem] leading-none font-medium tracking-[0.06em] text-ink'
  const files = readdirSync(path.join(SRC, 'views'))
    .filter((f) => f.endsWith('.vue'))
    .map((f) => path.join(SRC, 'views', f))

  const offenders: string[] = []
  let scanned = 0

  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (!line.includes('<h1')) return
      // 只给读屏用的 h1 不承载视觉尺度，页面名字由小票抬头显示
      if (line.includes('sr-only')) return
      scanned++
      // 属性能换行，往下再看 3 行
      const block = lines.slice(i, i + 4).join(' ')
      if (!block.includes(TITLE)) {
        offenders.push(`${path.relative(SRC, file)}:${i + 1}`)
      }
    })
  }

  assert.ok(scanned > 0, '一个页标题都没扫到，这条守卫在空转')
  assert.deepEqual(
    offenders,
    [],
    `这些页标题没有用统一的尺度：${offenders.join(', ')}`,
  )
})

test('动效用于页面与操作反馈，不逐票入场且尊重减弱动效', () => {
  const css = readFileSync(path.join(SRC, 'assets/main.css'), 'utf8')
  const paper = readFileSync(path.join(SRC, 'components/receipt/ReceiptPaper.vue'), 'utf8')
  assert.ok(!css.includes('@keyframes receipt-print'), '每张小票不应重复自动入场')
  assert.ok(!paper.includes('animationDelay'), '不应逐票叠加入场延迟')
  assert.ok(css.includes('.route-page-enter-active'), '子路由缺少操作反馈')
  const page = /--motion-page:\s*(\d+)ms/.exec(css)
  const panel = /--motion-panel:\s*(\d+)ms/.exec(css)
  assert.ok(page && Number(page[1]) <= 360, '页面切换时间超出预算')
  assert.ok(panel && Number(panel[1]) <= 500, '面板展开时间超出预算')
  assert.ok(/prefers-reduced-motion:[\s\S]*?animation-duration:\s*0.01ms !important/.test(css))
  assert.ok(/prefers-reduced-motion:[\s\S]*?transition-duration:\s*0.01ms !important/.test(css))
  assert.ok(/prefers-reduced-motion:[\s\S]*?body::after\s*\{\s*animation:\s*none !important/.test(css))
})

test('「本月」不能写死在描述所看月份的文案里', () => {
  // 历史月份文案不得固定称为本月，月份切换按钮除外。
  const files = [
    ...readdirSync(path.join(SRC, 'views')).map((f) => path.join(SRC, 'views', f)),
    ...readdirSync(path.join(SRC, 'components')).map((f) => path.join(SRC, 'components', f)),
    ...readdirSync(path.join(SRC, 'components/settings')).map((f) => path.join(SRC, 'components/settings', f)),
  ].filter((f) => f.endsWith('.vue') && !f.endsWith('MonthSwitcher.vue'))

  const offenders: string[] = []
  let scanned = 0

  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '')
      if (!code.includes('本月')) return
      // 注释不算
      if (/^\s*(\*|\/\*|<!--)/.test(code)) return
      scanned++
      if (!code.includes('isCurrentMonth')) {
        offenders.push(`${path.relative(SRC, file)}:${i + 1}  ${code.trim().slice(0, 50)}`)
      }
    })
  }

  assert.ok(scanned > 0, '一处「本月」都没扫到，这条守卫在空转')
  assert.deepEqual(
    offenders,
    [],
    `这些地方把「本月」写死了，翻到历史月份时会是错的：\n  ${offenders.join('\n  ')}`,
  )
})

test('承载撕边的元素不能被裁切', () => {
  // 纸面图层包含完整撕边，动画仅裁切内容层。
  const css = readFileSync(path.join(SRC, 'assets/main.css'), 'utf8')
  const lines = css.split('\n')

  const SKIN = /^\.(receipt|receipt-paper)\b/
  const CLIPPER = /clip-path|overflow\s*:\s*(hidden|clip)/
  const offenders: string[] = []
  let rules = 0

  lines.forEach((line, i) => {
    if (!SKIN.test(line.trim())) return
    rules++
    // 规则可能换行，往下看 6 行
    const block = lines.slice(i, i + 7).join('\n')
    for (const decl of block.split(/[{}]/)) {
      if (CLIPPER.test(decl)) {
        offenders.push(`${i + 1}:${decl.trim().split('\n')[0].slice(0, 46)}`)
        break
      }
    }
  })

  assert.ok(rules > 0, '一条 .receipt / .receipt-paper 规则都没扫到，守卫在空转')
  assert.deepEqual(
    offenders,
    [],
    `这些规则会裁掉撕边的齿：\n  ${offenders.join('\n  ')}`,
  )
})
