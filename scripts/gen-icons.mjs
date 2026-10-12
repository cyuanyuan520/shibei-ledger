/**
 * 从 public/icon.svg 生成 PWA 需要的全部 PNG 图标。
 *
 *   npm run icons
 *
 * 为什么要脚本而不是手工导图：图标是构建输入，必须能被任何人复现。
 * 向量源文件（public/icon.svg）是唯一真源，PNG 只是它的产物。
 *
 * maskable 版本的处理：把「贝」围绕画布中心缩到 80%，底色墨块保持满幅。
 * Android 会把 maskable 图标裁成圆形、方圆形或水滴形，安全区是内切圆（直径 80%）；
 * 缩小主体是唯一能保证被任意形状裁切后笔画仍然完整的手段。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { Resvg } from '@resvg/resvg-js'

const ROOT = path.resolve(import.meta.dirname, '..')
const SOURCE = path.join(ROOT, 'public', 'icon.svg')
const OUT_DIR = path.join(ROOT, 'public', 'icons')

/**
 * 与 --ink 一致。写死是必要的：SVG 里读不到 CSS 变量。
 *
 * ★ 它曾经写的是 #1A1D1C，而注释就写着「与 --ink 一致」——
 *   而 --ink 是 #0A0A0A。一句写着「一致」的注释比没有注释更坏：
 *   下一个人读到这里就不会去核对。
 *
 *   现在 test/theme.test.ts 里有一条测试盯着这个常量与 --ink 相等。
 *   （它同时也盯着 public/icon.svg 与 favicon.svg 里的色值 ——
 *    那两个才是图标真正的颜色来源，这个常量只用于 maskable 的底。）
 */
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
