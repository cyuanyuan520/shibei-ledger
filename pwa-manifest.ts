/** 开发与生产共用的 PWA 配置，颜色须与主题 counter 保持一致。 */
import type { ManifestOptions } from 'vite-plugin-pwa'

export const PWA_MANIFEST = {
  id: '/',
  name: '拾贝记账',
  short_name: '拾贝记账',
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
