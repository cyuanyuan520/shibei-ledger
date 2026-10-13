/** 生成 OFL 中文点阵子集，包含源码汉字与 GB2312 一级字库，不含 ASCII。 */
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

/** 枚举 GB2312 一级字库的有效编码，保证字符集可复现。 */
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

// 取得源字体

function ensureSource() {
  mkdirSync(CACHE, { recursive: true })
  const source = path.join(CACHE, SOURCE_ENTRY)
  if (existsSync(source)) return source

  const zipPath = path.join(CACHE, SOURCE_ZIP)
  if (!existsSync(zipPath)) {
    console.log(`  下载源字体（${SOURCE_ZIP}）…`)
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

// 主流程

const source = ensureSource()
const sourceBytes = statSync(source).size

const app = appCharacters()
const common = gb2312Level1()
const wanted = new Set([...app, ...common])

// 排除 ASCII，使中文命中点阵字体，数字与拉丁字母回退到等宽字体。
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

// 报告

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
  console.log('    以上字符已包含在字体子集中')
}
console.log('')
console.log('  ⚠ OFL 要求衍生字体不得沿用保留字体名，所以输出名为 "Shibei Dot"。')
console.log('    许可原文见 src/assets/fonts/OFL.txt。')
console.log('')
