/** 本地开发使用与 Vercel 相同的 API 入口，仅补齐平台提供的请求体与 Cookie。 */
import type { IncomingMessage } from 'node:http'
import path from 'node:path'
import { loadEnv, type Plugin } from 'vite'

/** 请求体上限。与 Vercel 的 4.5MB 平台上限保持同一量级。 */
const MAX_BODY_BYTES = 2 * 1024 * 1024

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    const key = part.slice(0, eq).trim()
    if (!key) continue
    const raw = part.slice(eq + 1).trim()
    try {
      cookies[key] = decodeURIComponent(raw)
    } catch {
      cookies[key] = raw
    }
  }
  return cookies
}

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** 请求体解码与平台 helpers 一致，无效 JSON 交给接口校验返回 400。 */
async function readBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const raw = await readRawBody(req)
  if (raw.length === 0) return undefined
  const text = raw.toString('utf8')
  const type = String(req.headers['content-type'] ?? '')
  if (type.includes('application/json')) {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return undefined
    }
  }
  if (type.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text))
  }
  return text
}

const REQUIRED_SERVER_ENV = ['DATABASE_URL', 'SESSION_SECRET', 'APP_ACCESS_KEY'] as const

export function devApi(): Plugin {
  let root = process.cwd()
  return {
    name: 'shibei:dev-api',
    apply: 'serve',
    configResolved(config) {
      root = config.root
      // 服务端变量仅注入 process.env，不暴露到客户端 import.meta.env。
      const fileEnv = loadEnv(config.mode, config.envDir ?? root, '')
      for (const [name, value] of Object.entries(fileEnv)) {
        if (process.env[name] === undefined) process.env[name] = value
      }
      const missing = REQUIRED_SERVER_ENV.filter((name) => !process.env[name]?.trim())
      config.logger.warn(missing.length > 0
        ? `[拾贝] 缺少服务端环境变量：${missing.join('、')}。请参考 .env.example 配置。`
        : '[拾贝] 服务端环境变量已就绪，/api 处理函数将在本进程内运行。')
    },
    configureServer(server) {
      const file = path.join(root, 'api/index.ts')
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '/').split('?')[0]
        if (pathname !== '/api' && !pathname?.startsWith('/api/')) return next()

        void (async () => {
          try {
            const mod = await server.ssrLoadModule(file.split(path.sep).join('/')) as { default: (r: unknown, s: unknown) => Promise<void> }
            const augmented = req as IncomingMessage & Record<string, unknown>
            augmented.cookies = parseCookies(req.headers.cookie)
            augmented.body = await readBody(req)
            await mod.default(augmented, res)
          } catch (error) {
            server.ssrFixStacktrace?.(error as Error)
            server.config.logger.error(`[dev-api] API 执行失败\n${String(error)}`)
            if (!res.headersSent) {
              res.statusCode = 500
              res.setHeader('content-type', 'application/json; charset=utf-8')
            }
            if (!res.writableEnded) res.end(JSON.stringify({ error: '本地 API 执行失败' }))
          }
        })()
      })
    },
  }
}
