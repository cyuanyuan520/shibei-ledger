// @vitest-environment node
//
// ★ 显式声明 node 环境。
//   这个文件只用 node: 内建模块（fs / path / assert），没有 DOM 需求，
//   而 vitest.config.ts 的全局 environment 是 happy-dom。
//   现在的 vitest 版本在 happy-dom 下仍然解析 node: 内建模块，所以不加也能过 ——
//   但那是**依赖一个没被承诺的行为**：一次小版本升级就可能让这四个文件在 import 阶段报
//   「No such built-in module: node:」，而症状是测试数量悄悄变少而不是变红。
//   一行 pragma 换掉这个不确定性。

/**
 * 前端静态守卫。
 *
 *   npm test
 *
 * ── 为什么需要这样一条测试 ──
 *
 * 本项目有 58 项打到真实 HTTP + 真实 Neon 的端到端测试，它们对服务端很严格；
 * 但**前端一行都没有覆盖**。而这个缺口刚刚以最坏的形式暴露过一次：
 *
 *   DayReceipt.vue 里写着 `const dayExpense = props.group.expenseCents`。
 *
 * 父组件用 `v-for` + `:key="group.date"` 渲染它，所以同一天的分组实例是
 * **被复用而不是重建**的。props 解构成常量之后，那个常量停在首次渲染的值上 ——
 * 界面不报错、不空白、不闪烁，只是安静地显示一个旧数字。
 *
 * 后果：用户今天先记 ¥50 再记 ¥20，列表两行加起来 70，日计写 50，
 * 而页头的月结算写 70。同一屏上两个都「看起来对」的数字。它不会自愈 ——
 * 重新拉数据也不行，只有换月份或换路由才恢复。
 *
 * 这类 bug 的形态很固定：**它只在「组件被复用」时才出现**，
 * 所以写组件的人只要在干净的一次性环境里手点一遍，永远看不到它。
 * 端到端测试同理 —— 它们看不到前端内部的响应式契约。
 *
 * ── 这条守卫的定位 ──
 *
 * 它是一条**针对特定模式的静态检查**，不是通用的正确性保证。
 * 它抓的是「在 script setup 顶层把 props 解构成常量」这一种写法 ——
 * 本仓里出现过一次的那种。它不会抓响应式问题的其它形态。
 *
 * 真正的答案是引入组件测试基建（vitest + @vue/test-utils），
 * 断言「props 变化必须反映到 DOM」。在那之前，这条守卫比什么都没有强得多：
 * 它零依赖、跑得快、而且只在真的出现这个模式时才报。
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { test } from 'vitest'

/**
 * 项目根目录。
 *
 * 不能用 `import.meta.url` / `import.meta.dirname`：vitest 会转换模块，
 * 到时 `import.meta.url` 不再是 file: 协议，`fileURLToPath` 会抛
 * 「The URL must be of scheme file」。vitest 默认把 cwd 设为配置所在目录，
 * 而 `npm test` 也总是从项目根跑，所以 cwd 是稳的。
 */
const SRC = path.resolve(process.cwd(), 'src')

// 一条静态检查最怕的是「它其实什么也没检查」：目录推导错了、扫到空集合，
// 于是永远绿灯。所以先把这个前提本身断言掉。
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

/**
 * 找出 script setup 顶层的 props 快照。
 *
 * ── 覆盖的四种写法 ──
 *
 *   const a = props.x            取属性
 *   const a = props.x.y          取嵌套属性
 *   const a = props?.x           可选链       ← 曾经漏掉
 *   const a = props['x']         下标       ← 曾经漏掉
 *   const { x } = props          解构       ← 曾经漏掉，且是最常被写出来的形式
 *
 * ★ 前三版只匹了 `^const \w+ = props\.[\w.]+$`，于是它对**自己的名字**撒谎：
 *   文件头写着「它抓的是把 props 解构成常量这一种写法」，而解构恰好逃得掉。
 *   用探针组件验过：
 *
 *     const { group } = props                    ← 不报（字面意义上的「解构成常量」）
 *     const dayExpense = props.group.expenseCents ← 报 ✓
 *     const dayIncome = props.group?.expenseCents ← 不报
 *     const viaBracket = props['group']           ← 不报
 *
 *   而可选链正是 DayReceipt 那次 P0 的**同期变体**。
 *
 * ── 判定要点 ──
 *
 *   - 必须**在顶层**（行首不缩进）。写在 `watch` / `computed` 回调体内的
 *     `const x = props.y` 是安全的，那是每次重新执行时重新取值。
 *   - 右边必须以 `props` 开头。`const x = computed(() => props.y)` 不匹配。
 *   - 先剥掉注释：**一段引用同一段代码的注释会被当成代码** ——
 *     这个坑在这个仓库里踩过两次（朴素的字符串替换、以及首屏色值守卫）。
 */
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
  // 一条静态检查最怕的是「它其实什么也没检查」—— 比如正则写错导致永远不匹配，
  // 于是永远绿灯。这里用正反样本把这条守卫钉住。
  //
  // ★ 这组样本里前四个曾经全都是「应当报但没报」的 —— 见函数注释。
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

  // 注释里引用同一段代码不算 —— 这个坑在本仓里踩过两次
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

/**
 * ★ 反白块只能表达一个意思。
 *
 * `ReceiptTotal` 里原先写着「整个应用里只有一处用它」—— 那句是**错的**：
 * 它出现在两张小票上（概览的月结、统计的月度合计）。
 * 而那是对的：同一件事的两个视图，不是两个重点。
 *
 * 所以真正要守的不是「用了几次」，而是**只用它说一件事**：反白 = 结余。
 * 拿它去标「超支」或者「预算用尽」，反白就贬值为一个普通的强调色 ——
 * 而强调色用满之后就没有重点了。
 */
test('反白块（variant="reverse"）只能用来标结余', () => {
  const files = walk(SRC)
  const offenders: string[] = []
  let uses = 0

  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (!line.includes('variant="reverse"')) return
      uses += 1
      /*
       * 属性可能恰好不在同一行（格式化之后会分多行），所以上下各看 6 行。
       *
       * 不能只看同一行：那样会在排版变了一下之后安静地少扫到一次，
       * 而「少扫到」在这类守卫里的表现就是**永远绿** ——
       * 这个项目已经在同一个形状上踩过四次（色彩守卫、readBoot、
       * 重命名、以及本轮的 safe-area 断言）。
       * 所以下面还有一条 uses > 0，防它空转。
       */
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
  /**
   * RouterLink 的 exact-active-class 会再补一条 text-paper，而静态类里
   * 已经有 text-paper/55；border-paper 与 border-transparent 同理。
   * 同一个属性上的两条工具类，胜负由 Tailwind 的输出顺序决定，实测
   * border-transparent 排得更靠后，当前页因此与未选中项完全相同。
   *
   * 当前页的样式改为挂在 aria-current="page" 上，带属性选择器的变体
   * 特异性更高，与输出顺序无关。
   */
  const raw = readFileSync(path.join(SRC, 'components/AppNav.vue'), 'utf8')

  assert.ok(raw.includes('主导航'), 'AppNav.vue 没读对，这条守卫在空转')

  // 注释里会引用 exact-active-class 这个词来解释为什么不用它，
  // 所以必须先剥掉注释再扫，否则守卫永远红。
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
  /**
   * ledger store 是单例，账户与分类由 ensure() 惰性加载。
   * 一个视图如果直接读 netWorthCents / accounts / tree 而不调用它，
   * 数据就一直是初值 —— 单独打开这一页永远不对，而先去过设置页
   * 或打开过记一笔再回来又是好的，换个入口就复现不了。
   *
   * 概览页的「全部账户净资产」就是这样长期不显示的。
   *
   * revision 不在其列：它是 store 内部的计数器，初值就是有效值。
   */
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
  /**
   * 提示行出现与消失会让面板高度变化，而这件事恰好发生在键盘弹起、
   * 正在输入金额的那一刻：实测输入第一位数字时整个面板连同数字键盘
   * 一起跳 30px（sheetH 539 → 509，padTop 486 → 516）。
   *
   * 所以 blockedReason 只能承载「按钮灰掉」说不出口的原因，例如
   * 转出与转入是同一个账户。金额为空、分类未选都不算 ——
   * 两处都在屏幕上，保存键是灰的，一眼可见。
   */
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
  /**
   * 备注是一行无边框的文字，位于两条发丝分隔线之间。
   * 全局的 :focus-visible 给它画的是 2px 实线描边 —— 实测包围盒
   * (20, 400, 484, 441)，一个 464×41 的纯黑矩形，像表单输入框，
   * 在这个设计里格格不入。
   *
   * 改成让这一行的分隔线加墨：focus-visible 时 outline 关掉，
   * 换成 2px 的内阴影下划线。实测差异区域只剩 (20, 441, 484, 443)，
   * 一条 464×2 的墨色线。
   */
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
  /**
   * 页面标题是四个页面共有的一个尺度。设置页曾经自己用了 1.75rem
   * （28px），而其余三处是 0.9375rem（15px）—— 它成了全站最大的字，
   * 而它只是一页的标题。
   *
   * 尺度统一写在 TITLE 里。改这一处等于改全部，不会再有某一页自己放大。
   */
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

test('小票入场动画尊重减弱动效，且不超时间预算', () => {
  /**
   * 两条都是会被无声破坏的：
   *
   * 1. prefers-reduced-motion: reduce 必须把动画关掉。前庭失调的用户打开
   *    这个开关之后，任何自上而下扫过的动画都还在，只是没人告诉他们。
   *    实测：开启后 clip-path 只剩一个取值 none。
   *
   * 2. 时长封顶 200ms。记账是高频动作，入场的每一毫秒都在等人。
   */
  const css = readFileSync(path.join(SRC, 'assets/main.css'), 'utf8')

  assert.ok(css.includes('@keyframes receipt-print'), '找不到入场动画，这条守卫在空转')

  const reduced = css.slice(css.indexOf('prefers-reduced-motion'))
  assert.ok(
    /prefers-reduced-motion[\s\S]{0,200}receipt-print[\s\S]{0,120}animation:\s*none/.test(reduced),
    '减弱动效时没有关掉小票入场动画',
  )

  const declared = /receipt-print\s+(\d+)ms/.exec(css)
  assert.ok(declared, '找不到动画时长')
  assert.ok(
    Number(declared[1]) <= 200,
    `入场动画 ${declared[1]}ms 超过了 200ms 的预算`,
  )
})

test('「本月」不能写死在描述所看月份的文案里', () => {
  /**
   * 用户能翻到任何一个历史月份，而「本月」这几个字在那些月份里全是错的。
   * 曾经的样子是：抬头徽章已经正确写着「历史」，正文里却还是
   * 「本月消费天数」「本月笔数」「本月共 0 笔」—— 同一屏自相矛盾。
   *
   * 规则：提到「本月」的那一行必须同时出现 isCurrentMonth，
   * 也就是它必须是判断出来的，而不是写死的。
   *
   * MonthSwitcher 的「本月」是回到当月的按钮，不在这个规则里 ——
   * 它整个组件就是为这件事存在的。
   */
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
