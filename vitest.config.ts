/**
 * 测试配置。
 *
 * ── 为什么这里另起一份，而不是复用 vite.config.ts ──
 *
 * 复用会把 VitePWA 与 devApi 插件一起拉进测试环境：前者需要一次完整构建才能
 * 产出 SW，后者会去挂载 api/ 下的处理函数并连数据库。单元测试不该有这些依赖 ——
 * 一个测试跑三秒、还需要真实数据库，最后就没人跑了。
 *
 * 代价是 resolve.alias 有两份。这个代价是可接受的：
 * 两份别名对不上时，测试会立刻以「找不到模块」失败，是一个响亮的错，
 * 不是沉默的错。用 mergeConfig 去消掉这 4 行重复反而不划算。
 *
 * ── 两套 runner 的分工 ──
 *
 *   npm test        → vitest run           单元测试（纯逻辑 + 组件）
 *   npm run test:e2e → node --test         集成测试（打真实 HTTP + 真实 Neon）
 *
 * 集成测试留在 Node 自带的 runner 上：它们是一堆 .mjs，直接 fetch，
 * 没有任何需要打包的东西，而 node --test 零配置、启动最快。
 * 单元测试需要编译 .vue 与解析别名，那是 vitest 的活。
 */
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],

  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },

  test: {
    // happy-dom 而不是 jsdom：主要差在启动速度与新增 API 的跟进速度，
    // 而我们需要的只是「有 DOM 可以挂组件」。
    environment: 'happy-dom',

    // 测试与被测代码从同一份 tsconfig 取类型，不再单独维护一套。
    include: ['test/**/*.test.ts'],
    exclude: ['test/*.integration.mjs', 'node_modules/**'],

    globals: false,

    // 让每个用例的失败都指向具体断言，而不是一坨堆栈
    reporters: ['default'],
  },
})
