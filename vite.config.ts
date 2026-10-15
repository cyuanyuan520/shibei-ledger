import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { PWA_MANIFEST } from './pwa-manifest.ts'
import { devApi } from './tools/dev-api.ts'
import { devPwa } from './tools/dev-pwa.ts'

export default defineConfig({
  plugins: [
    vue(),
    tailwindcss(),

    // 开发服务器同时提供 API。
    devApi(),

    // 补上 dev 下缺失的 manifest（原因见该文件顶部注释）
    devPwa(),

    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: PWA_MANIFEST,
      workbox: {
        // 预缓存应用资源与字体，不缓存 API 响应。
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        navigateFallback: '/index.html',
        // 私人数据由 IndexedDB 和同步队列管理，API 不进入 HTTP 缓存。
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],

  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // 跨端共享的领域类型与契约；服务端侧走相对路径，以便普通 Node 也能直接跑
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },

  server: {
    port: 5173,
    // 默认仅绑定本机 IPv4，局域网预览须显式使用 dev:lan。
    host: '127.0.0.1',
  },

  build: {
    target: 'es2022',
    sourcemap: false,
    // 资源独立输出以便缓存，并避免 CSP 允许 data 字体来源。
    assetsInlineLimit: 0,
  },

  // 版本号只有一个来源：package.json。构建时注入，避免各处手写而漂移。
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
  },
})
