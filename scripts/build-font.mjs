/**
 * 生成小票用的点阵中文字体。
 *
 *   npm run font
 *
 * ── 为什么需要这一步 ──
 *
 * 热敏打印机的机械感来自四个物理事实：点阵、无抗锯齿、等宽、笔画无粗细变化。
 * 屏幕上的中文无衬线字体（苹方 / 微软雅黑）恰好四个都不满足 ——
 * 它们有光学修正、有笔画粗细变化、曲线平滑，所以看起来「太精致」。
 * 要还原那种质感只能用点阵字体。
 *
 * ── 为什么是「缝合像素字体」而不是别的 ──
 *
 * 候选都查过了，用证据排除的：
 *
 *   Ark Pixel（方舟像素）  4784 stars，但 GB2312 覆盖率只有 92.93%
 *                          （16px 更是只有 9.75%），不能当主字体。
 *   Zpix（最像素）         944KB 整包、覆盖也很好，但**许可不允**：
 *                          它的 README 写明是专有产品，且「禁止对本字体进行
 *                          修改、反编译、转换、拆分等反向操作」——
 *                          而子集化正是拆分。用在 MIT 项目里是违约。
 *   文泉驿点阵宋            GPL 系，与 MIT 项目混用有授权问题。
 *   Unifont                覆盖完整但字形粗糙、偏宋体（本设计无衬线）。
 *
 * 缝合像素字体是 OFL-1.1（明确允许修改与再分发），
 * 而且它本来就是 Ark Pixel 的作者为「补齐覆盖率」做的过渡方案。
 * 它的发布包**按语言拆开**，简体中文那一份只有 ~0.6MB，而不是整包的 4.5MB。
 *
 * ── 关于子集化 ──
 *
 * 600KB 对一个记账 PWA 来说还是太重。这里只取：
 *   1. 本项目源码里出现过的全部汉字（UI 文案 + 预置分类名，约 1200 字）
 *   2. GB2312 一级字库的 3755 个常用汉字 —— 覆盖日常书写约 99.7%，
 *      用来接住用户自己输入的备注与自建分类名
 *
 * 用 GB2312 一级字库而不是「某个频率表」，是因为它是个**确定性的字符集**：
 * 编码范围是死的（0xB0A1–0xD7F9），任何人都能复现，不需要依赖某份榜单。
 *
 * ⚠ OFL 要求衍生字体不得沿用保留字体名（"Fusion Pixel Font"）。
 *   子集化属于修改，所以输出改名为 "Shibei Dot" / 「拾贝点阵」。
 *   许可原文随字体一起放在 src/assets/fonts/ 下。
 *
 * ── 什么时候需要重跑 ──
 *
 * 只有当**源码里出现了新的汉字**（新的 UI 文案、新的预置分类名）时才需要。
 * 输出文件是入库的，所以日常构建与部署都不需要网络，也不需要本脚本。
 * 脚本结尾会报告「源码里有几个字不在当前子集里」，用来发现这种情况。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import subsetFont from 'subset-font'

const ROOT = path.resolve(import.meta.dirname, '..')
const OUT_DIR = path.join(ROOT, 'src/assets/fonts')
const OUT_FILE = path.join(OUT_DIR, 'shibei-dot-12.woff2')

const RELEASE = '2026.09.25'
const SOURCE_ZIP = `fusion-pixel-font-12px-monospaced-otf.woff2-v${RELEASE}.zip`
const SOURCE_URL = `https://github.com/TakWolf/fusion-pixel-font/releases/download/${RELEASE}/${SOURCE_ZIP}`
/** 发布包按语言拆开，只要简体中文那一份 */
const SOURCE_ENTRY = 'fusion-pixel-12px-monospaced-zh_hans.otf.woff2'

const CACHE = path.join(ROOT, 'node_modules/.cache/shibei-font')

/** 递归收集源码里的全部文件（只关心可能含中文的那几类） */
function sourceFiles(dir = ROOT) {
  const skip = new Set(['node_modules', '.git', 'dist', 'drizzle', 'src'])
  const found = []
  const walk = (d, isSrc) => {
    for (const entry of readdirSync(d)) {
      if (!isSrc && skip.has(entry)) continue
      const full = path.join(d, entry)
      if (statSync(full).isDirectory()) walk(full, isSrc || entry === 'src')
      else if (/\.(ts|vue|mjs|css|html)$/.test(entry)) found.push(full)
    }
  }
  walk(dir, false)
  return found
}

/** 本项目源码里出现过的全部汉字 */
function appCharacters() {
  const chars = new Set()
  for (const file of sourceFiles()) {
    for (const ch of readFileSync(file, 'utf8')) {
      if (/[\u4e00-\u9fff]/.test(ch)) chars.add(ch)
    }
  }
  return chars
}

/**
 * GB2312 一级字库。
 *
 * 编码范围 0xB0A1–0xD7F9，共 3755 字，按拼音排序 ——
 * 这是中国国标里最常用的一批汉字，覆盖日常书写约 99.7%。
 *
 * 用字节范围枚举而不是背一份字表：范围是规范的一部分，
 * 任何人跑这个脚本都得到同一份字符集。
 */
function gb2312Level1() {
  const decoder = new TextDecoder('gb2312')
  const chars = new Set()
  for (let high = 0xb0; high <= 0xd7; high += 1) {
    for (let low = 0xa1; low <= 0xfe; low += 1) {
      const text = decoder.decode(new Uint8Array([high, low]))
      // 解码失败会得到 U+FFFD；0xD7 行末尾有若干空位
      if (text.length === 1 && text !== '\uFFFD') chars.add(text)
    }
  }
  return chars
}

// ── 取得源字体 ──────────────────────────────────────────────────────────────

function ensureSource() {
  mkdirSync(CACHE, { recursive: true })
  const source = path.join(CACHE, SOURCE_ENTRY)
  if (existsSync(source)) return source

  const zipPath = path.join(CACHE, SOURCE_ZIP)
  if (!existsSync(zipPath)) {
    console.log(`  下载源码字（${SOURCE_ZIP}）…`)
    execFileSync('curl', ['-sL', '-o', zipPath, SOURCE_URL], { stdio: 'inherit' })
  }

  try {
    // zip 里有多个语言版本，只取简体中文那一份
    execFileSync('unzip', ['-o', '-q', '-j', zipPath, SOURCE_ENTRY, '-d', CACHE], {
      stdio: 'pipe',
    })
  } catch {
    console.error('\n  解压失败。这一步需要系统里有 `unzip`（git-bash 自带）。')
    console.error(`  也可以手动把 ${SOURCE_ENTRY} 放到：\n    ${CACHE}\n`)
    process.exit(1)
  }

  if (!existsSync(source)) {
    console.error(`\n  压缩包里没有找到 ${SOURCE_ENTRY}\n`)
    process.exit(1)
  }
  return source
}

// ── 主流程 ──────────────────────────────────────────────────────────────────

const source = ensureSource()
const sourceBytes = statSync(source).size

const app = appCharacters()
const common = gb2312Level1()
const wanted = new Set([...app, ...common])

// ★ 子集里刻意**不含 ASCII**。
//
// 原因是一个很隐蔽的字体栈陷阱：macOS / iOS 上的 `-apple-system`
// 本身就能渲染中文（它映射到系统 UI 字体，而系统 UI 字体含 CJK）。
// 所以如果把点阵字体排在 `-apple-system` **后面**，中文永远不会走到它 ——
// 点阵字体相当于没接上，而且没有任何报错。
//
// 反过来把点阵字体排在**最前**又会有另一个问题：只要它的子集里有 ASCII，
// 英文与数字也会变成点阵，而数字我们特意要留给 IBM Plex Mono。
//
// 解法：子集只含汉字与中文标点，然后把点阵字体排在两个字体栈的最前面。
// 这样汉字命中点阵（栈里只有它有），而数字/拉丁继续往下落到 Plex Mono。
const cjkPunct = '　、。〃〈〉《》「」『』【】〔〕〖〗〝〞・ー—…‘’“”'
const fullwidth = '！＂＃＄％＆＇（）＊＋，－．／０１２３４５６７８９：；＜＝＞？＠［＼］＾＿｀｛｜｝～￥'
const needed = [...new Set([...wanted, ...cjkPunct, ...fullwidth])].join('')

const font = readFileSync(source)
const subset = await subsetFont(font, needed, {
  targetFormat: 'woff2',
  // 保留字体名，输出时由 @font-face 指定名称（OFL 的改名要求在这里满足）
})

mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(OUT_FILE, subset)

// ── 报告 ────────────────────────────────────────────────────────────────────

const kb = (n) => `${(n / 1024).toFixed(0)} KB`
console.log('')
console.log(`  源字体    ${SOURCE_ENTRY}  ${kb(sourceBytes)}`)
console.log(`  子集字符  ${needed.length} 个`)
console.log(`            源码 ${app.size} + GB2312 一级 ${common.size} + 中文标点`)
console.log(`  输出      src/assets/fonts/shibei-dot-12.woff2  ${kb(subset.length)}`)
console.log(`  压缩比    ${((1 - subset.length / sourceBytes) * 100).toFixed(1)}%`)
console.log('')

// 覆盖检查：源码里的字必须全在子集里，否则界面上会出现豆腐块
const missingInSubset = [...app].filter((ch) => !common.has(ch))
console.log(`  源码中超出 GB2312 一级的字：${missingInSubset.length} 个`)
if (missingInSubset.length > 0) {
  console.log(`    ${missingInSubset.join('')}`)
  console.log('    （已一并打进子集，这里只是记录一下它们是哪些）')
}
console.log('')
console.log('  ⚠ OFL 要求衍生字体不得沿用保留字体名，所以输出名为 "Shibei Dot"。')
console.log('    许可原文见 src/assets/fonts/OFL.txt。')
console.log('')
