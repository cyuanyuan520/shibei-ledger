/** 开发环境关闭 Service Worker 时，仍提供与生产一致的 PWA manifest。 */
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
