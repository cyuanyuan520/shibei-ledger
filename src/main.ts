/**
 * 拾贝记账 — 入口
 *
 * 字体策略（小票风）：
 *   - 等宽只加载 IBM Plex Mono 的 400 与 500 两档。收据打印机用的是等宽字模，
 *     而等宽让小数点跨行严格对齐 —— 「能竖着读成一列算术」靠的就是它。
 *   - 中文不额外下载字体，直接走系统无衬线栈（PingFang SC / HarmonyOS Sans /
 *     MiSans / 微软雅黑）。真实中文小票上汉字与数字本来就来自两套字模。
 *     省掉的是一整族中文字体：首屏更快，而小票本来也不该有衬线。
 *   - 全部自托管，不用 Google Fonts CDN：中国大陆无法访问，且 PWA 需要离线可用。
 */
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import './assets/main.css'

import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'

const app = createApp(App)

// 顺序要求：pinia 必须先于 router —— 路由守卫里会用到 session store。
app.use(createPinia())
app.use(router)
app.mount('#app')
