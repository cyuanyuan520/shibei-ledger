/** 从 SVG 生成 PWA 图标，maskable 主体限制在中心 80% 安全区。 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { Resvg } from '@resvg/resvg-js'

const ROOT = path.resolve(import.meta.dirname, '..')
const SOURCE = path.join(ROOT, 'public', 'icon.svg')
const OUT_DIR = path.join(ROOT, 'public', 'icons')

/** 图标背景须与主题 ink 色值一致，SVG 无法读取 CSS 变量。 */
const INK = '#0A0A0A'

const svg = readFileSync(SOURCE, 'utf8')
const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')

/** 围绕画布中心缩放，用于生成安全区内的 maskable 版本 */
const maskableSvg = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
  `<rect width="512" height="512" fill="${INK}"/>`,
  '<g transform="translate(256,256) scale(0.8) translate(-256,-256)">',
  inner,
  '</g>',
  '</svg>',
].join('\n')

const TARGETS = [
  { file: 'icon-192.png', size: 192, source: svg },
  { file: 'icon-512.png', size: 512, source: svg },
  { file: 'icon-maskable-512.png', size: 512, source: maskableSvg },
  // iOS 的「添加到主屏」只认 180×180，且不吃 manifest 里的图标
  { file: 'apple-touch-icon.png', size: 180, source: svg },
]

mkdirSync(OUT_DIR, { recursive: true })

for (const target of TARGETS) {
  const resvg = new Resvg(target.source, {
    fitTo: { mode: 'width', value: target.size },
    background: INK,
  })
  const png = resvg.render().asPng()
  const outPath = path.join(OUT_DIR, target.file)
  writeFileSync(outPath, png)
  console.log(`  ${target.file.padEnd(26)} ${target.size}×${target.size}  ${(png.length / 1024).toFixed(1)} KB`)
}

console.log(`\n已生成 ${TARGETS.length} 个图标 → public/icons/`)
