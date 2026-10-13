/** 单元测试仅加载 Vue 插件，不启用 PWA 或开发 API；集成测试使用 Node runner。 */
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
    // DOM 环境支持挂载 Vue 组件。
    environment: 'happy-dom',

    // 测试与被测代码从同一份 tsconfig 取类型，不再单独维护一套。
    include: ['test/**/*.test.ts'],
    exclude: ['test/*.integration.mjs', 'node_modules/**'],

    globals: false,

    // 让每个用例的失败都指向具体断言，而不是一坨堆栈
    reporters: ['default'],
  },
})
