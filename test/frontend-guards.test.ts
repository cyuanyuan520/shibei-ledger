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
 * 找出 script setup 顶层的 `const X = props.y` / `= props.y.z`。
 *
 * 判定要点：
 *   - 必须**在顶层**（缩进为零）。写在 `watch` / `computed` 回调体内的
 *     `const x = props.y` 是安全的，那是每次重新执行时重新取值。
 *   - 右边必须以 `props.` 开头。`const x = computed(() => props.y)` 不匹配。
 *   - 跳过注释行。
 *
 * 用正则而不是 AST：这里要抓的模式窄到可以用一句话说清楚，
 * 而引入一个解析器来抓它，成本远大于收益。
 */
interface PropSnapshot {
  line: number
  name: string
  text: string
}

function findPropSnapshots(source: string): PropSnapshot[] {
  const hits: PropSnapshot[] = []
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s+\*|^\s*\/\//.test(line)) continue
    if (!/^\S/.test(line)) continue // 只看向左顶格的语句
    const match = line.match(/^const\s+(\w+)\s*=\s*props\.[\w.]+\s*$/)
    if (match) hits.push({ line: i + 1, name: match[1], text: line.trim() })
  }
  return hits
}

test('不得把 props 解构成常量（组件复用时它会停在旧值上）', () => {
  const offenders: string[] = []

  for (const file of walk(SRC)) {
    if (file.includes(`${path.sep}components${path.sep}ui${path.sep}`)) continue // shadcn 拉来的，不归我们管
    const source = readFileSync(file, 'utf8')
    const script = source.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? ''
    for (const hit of findPropSnapshots(script)) {
      offenders.push(
        `${path.relative(path.resolve(SRC, '..'), file)}:${hit.line}  ${hit.text}`,
      )
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `\n发现把 props 解构成常量的写法：\n  ${offenders.join('\n  ')}\n\n` +
      '这几行在组件被复用时不会更新。改成 computed：\n' +
      '  const 名字 = computed(() => props.xxx.yyy)\n' +
      '或者干脆在模板里直接写 props 的路径（模板是每次渲染重新求值的）。\n' +
      '详见本文件顶部的说明。\n',
  )
})

test('守卫本身有效：空样本通过，典型样本报错', () => {
  // 一条静态检查最怕的是「它其实什么也没检查」—— 比如正则写错导致永远不匹配，
  // 于是永远绿灯。这里用两个反向样本把这条守卫钉住。
  assert.deepEqual(findPropSnapshots('const a = computed(() => props.x)\n'), [])
  assert.deepEqual(findPropSnapshots('  const a = props.x\n'), [], '缩进的不该报（在回调体内是安全的）')
  assert.equal(findPropSnapshots('const a = props.x.y\n').length, 1)
  assert.equal(findPropSnapshots('const a = props.x\n').length, 1)
})

test('守卫扫到了真实的文件（防止目录推导错导致空转）', () => {
  const files = walk(SRC)
  assert.ok(files.length > 20, `只扫到 ${files.length} 个 .vue 文件，目录推导大概有问题`)
  assert.ok(
    files.some((f) => f.endsWith(`${path.sep}DayReceipt.vue`)),
    '连 DayReceipt.vue 都没扫到，说明 scan 的根目录不对',
  )
})
