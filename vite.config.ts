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

    // 让 npm run dev 一条命令就能跑起 api/ 下的 Serverless 处理函数，
    // 不需要 vercel CLI，也不需要第二个端口做代理。
    devApi(),

    // 补上 dev 下缺失的 manifest（原因见该文件顶部注释）
    devPwa(),

    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: PWA_MANIFEST,
      workbox: {
        // 只预缓存应用外壳，加上那一个小票字体。
        //
        // 字体以前是排除在外的，因为宋体有上百个 unicode-range 分片，
        // 全量预缓存会在首次安装时产生几十 MB 下载。
        // 现在只有一个子集化的点阵字体（104KB），理由不再成立 ——
        // 而它对这本账簿的观感是决定性的，离线时丢掉它会直接变成另一套字体。
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        navigateFallback: '/index.html',
        // 账目数据绝不能进缓存：私人账本经不起「看到过期数字」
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
    // 显式绑到 IPv4 回环，而不是用默认的 'localhost'：
    //   - 不写 host 时 Node 可能只解析到 ::1，于是 127.0.0.1 连不上，脚本与代理会莫名其妙失败
    //   - 也刻意不写 host: true。绑 0.0.0.0 会把未加密的开发服务器（含 /api 接口
    //     与源码）暴露给同一网络里的所有人。真机预览需要时用 npm run dev:lan 按需开启。
    host: '127.0.0.1',
  },

  build: {
    target: 'es2022',
    sourcemap: false,
    // 禁止把资源内联成 data URI。
    //
    // 对中文衬线字体的 unicode-range 分片来说，内联是双重损害：
    //   1. 内联进 CSS 的字体是**无条件下载**的，按需加载的策略直接失效；
    //   2. base64 已经压过，gzip 再压不动 —— 它会实打实地占掉 CSS 体积。
    // 实测：阈值 4KB 时 6 个小分片被内联，占掉 56KB gzip 中的 21KB。
    // 关闭后这些小分片会各自成为可缓存的独立文件，且只在真用到时才取。
    // 副作用：font-src 不需要放宽到 data:，CSP 得以保持严格。
    assetsInlineLimit: 0,
  },

  // 版本号只有一个来源：package.json。构建时注入，避免各处手写而漂移。
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
  },
})
