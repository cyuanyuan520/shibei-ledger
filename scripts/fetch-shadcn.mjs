/**
 * 从 shadcn-vue 注册表拉取组件源码。
 *
 *   node scripts/fetch-shadcn.mjs [组件名...]
 *
 * ── 为什么不用 `npx shadcn-vue add` ──
 * shadcn 的组件本质就是「复制进你项目的源文件」，CLI 只负责把注册表里的
 * JSON 解开落盘。而 CLI 内部的 HTTP 客户端不认 HTTP_PROXY（Node 的原生 fetch
 * 在 v24 需要 NODE_USE_ENV_PROXY=1 才认，但 CLI 用的不是原生 fetch），
 * 于是在需要代理的网络环境下它只会报一句「Failed to fetch from registry」。
 *
 * 与其和环境较劲，不如自己取 JSON —— 注册表本来就是公开的静态资源，
 * 流程反而更透明：拉了什么、放了哪些文件、带了哪些 npm 依赖，全部打印出来。
 *
 * 同时它会递归解析 registryDependencies，所以只写业务组件名即可。
 * 已经手写并改造过的组件列在 KEEP 里，绝不被覆盖。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const REGISTRY = 'https://shadcn-vue.com/r/styles/new-york-v4'
const PREFIX = 'registry/new-york-v4/'

/**
 * 已按「贝账」设计语言手写、不允许被注册表版本覆盖的组件。
 * Button 的变体定义（靛墨实底、禁用态用空线框而不是半透明）是整套设计的落点之一。
 */
const KEEP = new Set(['button'])

/** 目标目录映射。注册表里的路径前缀决定文件该落到哪里。 */
const TARGETS = [
  ['ui/', 'src/components/ui/'],
  ['lib/', 'src/lib/'],
  ['composables/', 'src/composables/'],
  ['hooks/', 'src/composables/'],
]

const requested = process.argv.slice(2)
if (requested.length === 0) {
  console.error('\n  用法：node scripts/fetch-shadcn.mjs input label select ...\n')
  process.exit(1)
}

const npmDependencies = new Set()
const written = []
const visited = new Set()

/**
 * 注册表里的文件互相引用时写的是 `@/registry/new-york-v4/ui/button` 这种路径
 * （那是它们的发布目录）。落盘前必须改写成项目自己的别名，
 * 否则每个用到 Button 的组件都会报 TS2307。
 *
 * 这里就是 `shadcn-vue add` 自己做的那一步变换，漏掉它组件一个也编译不过。
 */
function rewriteAliases(content) {
  return content
    .replaceAll('@/registry/new-york-v4/ui/', '@/components/ui/')
    .replaceAll('@/registry/new-york-v4/lib/', '@/lib/')
    .replaceAll('@/registry/new-york-v4/composables/', '@/composables/')
    .replaceAll('@/registry/new-york-v4/hooks/', '@/composables/')
    .replaceAll('@/registry/new-york-v4/', '@/')
}

/**
 * @param {string} name
 * @param {string[]} chain 依赖链，用于在报告里说清「谁把它拉进来的」
 */
async function fetchComponent(name, chain) {
  if (visited.has(name)) return
  visited.add(name)

  const response = await fetch(`${REGISTRY}/${name}.json`)
  if (!response.ok) {
    throw new Error(`${name}.json 取不到（HTTP ${response.status}）${chain.length > 0 ? `，由 ${chain.join(' > ')} 引入` : ''}`)
  }
  const item = await response.json()

  for (const dependency of item.dependencies ?? []) npmDependencies.add(dependency)

  for (const file of item.files ?? []) {
    const relative = file.path.startsWith(PREFIX) ? file.path.slice(PREFIX.length) : file.path
    const target = TARGETS.find(([from]) => relative.startsWith(from))
    if (!target) {
      console.warn(`  跳过 ${relative}（不认识这个目录）`)
      continue
    }

    const [from, to] = target
    const destination = path.join(ROOT, to, relative.slice(from.length))

    // 手写组件保护：KEEP 里的是本项目刻意改过的，注册表版本会抹掉设计语言
    const topLevel = relative.slice(from.length).split('/')[0]
    if (from === 'ui/' && KEEP.has(topLevel)) {
      console.log(`  = ${name} → ${to}${relative.slice(from.length)}（已手写，保留）`)
      continue
    }

    await mkdir(path.dirname(destination), { recursive: true })
    await writeFile(destination, rewriteAliases(file.content), 'utf8')
    written.push([destination.slice(ROOT.length + 1).replaceAll('\\', '/'), name])
  }

  for (const dependency of item.registryDependencies ?? []) {
    await fetchComponent(dependency, [name, ...chain])
  }
}

for (const name of requested) {
  console.log(`\n▸ ${name}`)
  await fetchComponent(name, [])
}

console.log('\n──────── 写入的文件 ────────')
for (const [file, from] of written.sort((a, b) => a[0].localeCompare(b[0]))) {
  console.log(`  ${file}  ← ${from}`)
}

console.log('\n──────── 需要的 npm 依赖 ────────')
if (npmDependencies.size === 0) {
  console.log('  （无）')
} else {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
  const missing = []
  for (const dependency of [...npmDependencies].sort()) {
    const installed = pkg.dependencies?.[dependency] ?? pkg.devDependencies?.[dependency]
    console.log(`  ${dependency}${installed ? `  （已有 ${installed}）` : '  ← 缺失'}`)
    if (!installed) missing.push(dependency)
  }
  if (missing.length > 0) {
    console.log(`\n  安装：npm i ${missing.join(' ')}`)
  }
}
console.log('')
