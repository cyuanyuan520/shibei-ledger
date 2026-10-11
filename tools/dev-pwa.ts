/**
 * 开发期伺服 PWA manifest。
 *
 * 背景：我们刻意关掉了 dev 下的 Service Worker（devOptions.enabled: false），
 * 因为一面在开发时缓存一切的 SW 会让「改了代码没生效」变成常态。
 * 但 vite-plugin-pwa 的这个开关会连带不提供 manifest，于是
 * /manifest.webmanifest 落到 SPA 回退上返回 index.html，
 * 浏览器报 manifest 语法错误，本地也验证不了「添加到主屏」。
 *
 * 这里用同一份 PWA_MANIFEST 把缺口补上，开发与线上完全一致。
 */
import type { Plugin } from 'vite'
import { PWA_MANIFEST } from '../pwa-manifest.ts'

const MANIFEST_PATH = '/manifest.webmanifest'

export function devPwa(): Plugin {
  return {
    name: 'shibei:dev-pwa',
    apply: 'serve',

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '/').split('?')[0]
        if (pathname !== MANIFEST_PATH) return next()

        const body = JSON.stringify(PWA_MANIFEST, null, 2)
        res.statusCode = 200
        res.setHeader('content-type', 'application/manifest+json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.setHeader('content-length', Buffer.byteLength(body))
        res.end(body)
      })
    },
  }
}
