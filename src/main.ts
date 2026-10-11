/**
 * 拾贝记账 — 入口
 *
 * 字体策略（为此专门做的实测权衡）：
 *   - 中文衬线只加载 Noto Serif SC 的 unicode-range 分片版，且**只加载 600 一档**。
 *     不加载整块的 chinese-simplified 单文件 —— 后者单个字重就有 1.5MB，
 *     而分片版下浏览器只会下载页面实际用到字符所在的那几片（典型 1–5 片）。
 *     不加载 400：宋体只用于账簿的印刷性标签，本来就该是 600。
 *   - 中文正文不额外下载字体，直接用系统无衬线栈（PingFang SC / HarmonyOS Sans /
 *     MiSans / 微软雅黑）。这是首屏最快的选择，也避免第二个几 MB 的中文字体。
 *   - 金额数字用 IBM Plex Mono，等宽对齐是本设计的核心记忆点。
 *   - 全部自托管，不用 Google Fonts CDN：中国大陆无法访问，且 PWA 需要离线可用。
 */
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/noto-serif-sc/600.css'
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
