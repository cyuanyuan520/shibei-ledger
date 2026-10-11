/**
 * PWA manifest —— 唯一来源。
 *
 * 为什么单独成文件：它会被两处使用。
 *   - vite.config.ts：生产构建时由 vite-plugin-pwa 生成真实的 webmanifest 文件
 *   - tools/dev-pwa.ts：本地开发时直接把同一份内容伺服出去
 *
 * 如果只在 vite.config.ts 里内联，那么 `devOptions.enabled: false`（我们不要
 * dev 下的 Service Worker 缓存）会连带让 manifest 在 dev 下也不存在 ——
 * /manifest.webmanifest 会落到 SPA 回退上返回 index.html，浏览器报
 * 「Manifest: Syntax error」，而且本地根本没法验证「添加到主屏」。
 *
 * 颜色必须与 src/assets/main.css 的 --paper / --ink 手工保持一致：
 * manifest 是构建期产物，运行时拿不到 CSS 变量。
 *
 * 用 `satisfies` 而不是 `as const` 或类型注解：
 *   - `as const` 会把 icons 变成 readonly 数组，与 IconResource[] 不兼容
 *   - 类型注解会把字面量拓宽成 string，orientation 就不再匹配那个联合类型
 * `satisfies` 两者兼得：类型由 vite-plugin-pwa 校验，字面量保持字面量。
 */
import type { ManifestOptions } from 'vite-plugin-pwa'

export const PWA_MANIFEST = {
  id: '/',
  name: '拾贝记账',
  short_name: '拾贝',
  description: '开源、个人自部署的记账应用',
  lang: 'zh-CN',
  dir: 'ltr',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait',
  /** 台面色 —— 与 main.css 的 --counter 一致，见下方说明 */
  background_color: '#E8E8E8',
  /** 状态栏配色。首版不做深色模式，所以只有一个值。 */
  theme_color: '#E8E8E8',
  categories: ['finance', 'productivity'],
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    {
      src: '/icons/icon-maskable-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
} satisfies Partial<ManifestOptions>
