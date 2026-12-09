/** 应用入口，字体均由本地资源提供，中文点阵字体在主样式中声明。 */
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import './assets/main.css'

import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { recoverFromChunkError } from './lib/chunk-recovery'
import { installMotion } from './lib/motion'

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  recoverFromChunkError()
})

const app = createApp(App)
installMotion()

// 顺序要求：pinia 必须先于 router —— 路由守卫里会用到 session store。
app.use(createPinia())
app.use(router)
app.mount('#app')
