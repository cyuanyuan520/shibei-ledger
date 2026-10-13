/** 将文件路由 API 挂载到 Vite，使用标准 Node HTTP 能力，静态路由优先于动态路由。 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import path from 'node:path'
import { loadEnv, type Plugin } from 'vite'

/** 请求体上限。与 Vercel 的 4.5MB 平台上限保持同一量级。 */
const MAX_BODY_BYTES = 2 * 1024 * 1024

interface Resolved {
  file: string
  params: Record<string, string>
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    const key = part.slice(0, eq).trim()
    if (!key) continue
    const raw = part.slice(eq + 1).trim()
    try {
      out[key] = decodeURIComponent(raw)
    } catch {
      out[key] = raw
    }
  }
  return out
}

function parseQuery(url: string): Record<string, string | string[]> {
  const params = new URL(url, 'http://localhost').searchParams
  const out: Record<string, string | string[]> = {}
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key)
    out[key] = all.length > 1 ? all : all[0]!
  }
  return out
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

/** 按 content-type 解析请求体，语义对齐 Vercel 的行为 */
async function readBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const raw = await readRawBody(req)
  if (raw.length === 0) return undefined

  const type = String(req.headers['content-type'] ?? '')
  const text = raw.toString('utf8')

  if (type.includes('application/json')) {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return undefined
    }
  }
  if (type.includes('application/x-www-form-urlencoded')) {
    const out: Record<string, string> = {}
    for (const [k, v] of new URLSearchParams(text)) out[k] = v
    return out
  }
  return text
}

/** 把 Windows 的 `\` 归一为 `/`，Vite 的模块解析在 Windows 上更认后者 */
function toModuleId(absolute: string): string {
  return absolute.split(path.sep).join('/')
}

function isFile(p: string): boolean {
  try {
    return existsSync(p) && statSync(p).isFile()
  } catch {
    return false
  }
}

function isDir(p: string): boolean {
  try {
    return existsSync(p) && statSync(p).isDirectory()
  } catch {
    return false
  }
}

function readdirSafe(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

/** `[xxx]` 形式的动态段 */
const DYNAMIC_SEGMENT = /^\[([A-Za-z0-9_]+)\]$/
/** `[...xxx]` 形式的捕获全段 */
const CATCH_ALL_SEGMENT = /^\[\.\.\.([A-Za-z0-9_]+)\]$/

/** 按精确目录、精确文件、动态段、剩余路径的顺序解析路由。 */
function resolveIn(root: string, segments: string[]): Resolved | null {
  if (segments.length === 0) {
    const index = path.join(root, 'index.ts')
    return isFile(index) ? { file: index, params: {} } : null
  }

  const [head, ...rest] = segments

  const exactDir = path.join(root, head)
  if (isDir(exactDir)) {
    const found = resolveIn(exactDir, rest)
    if (found) return found
  }

  if (rest.length === 0) {
    const exactFile = path.join(root, `${head}.ts`)
    if (isFile(exactFile)) return { file: exactFile, params: {} }
  }

  const entries = readdirSafe(root)

  // 去掉扩展名后匹配单路径动态参数。
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const matched = DYNAMIC_SEGMENT.exec(entry.name)
      if (!matched) continue
      const found = resolveIn(path.join(root, entry.name), rest)
      if (found) return { file: found.file, params: { [matched[1]!]: head, ...found.params } }
      continue
    }

    if (rest.length > 0 || !entry.isFile() || !entry.name.endsWith('.ts')) continue
    const matched = DYNAMIC_SEGMENT.exec(entry.name.slice(0, -3))
    if (matched) {
      return { file: path.join(root, entry.name), params: { [matched[1]!]: head } }
    }
  }

  // `[...slug]`：吃掉剩余所有段
  for (const entry of entries) {
    const matched = entry.isFile()
      ? CATCH_ALL_SEGMENT.exec(entry.name.replace(/\.ts$/, ''))
      : CATCH_ALL_SEGMENT.exec(entry.name)
    if (!matched) continue

    const params = { [matched[1]!]: segments.join('/') }

    if (entry.isDirectory()) {
      const index = path.join(root, entry.name, 'index.ts')
      if (isFile(index)) return { file: index, params }
      continue
    }

    if (entry.isFile() && entry.name.endsWith('.ts')) {
      return { file: path.join(root, entry.name), params }
    }
  }

  return null
}

/** 缺失配置会让接口返回 500 —— 早点在终端里说出来比让用户看白屏好 */
const REQUIRED_SERVER_ENV = ['DATABASE_URL', 'SESSION_SECRET'] as const

/** 访问密钥明文与旧版哈希二者其一即可。 */
function missingServerEnv(): string[] {
  const missing: string[] = REQUIRED_SERVER_ENV.filter((name) => !process.env[name]?.trim())
  if (!process.env.APP_ACCESS_KEY?.trim() && !process.env.APP_ACCESS_KEY_HASH?.trim()) {
    missing.push('APP_ACCESS_KEY')
  }
  return missing
}

export function devApi(): Plugin {
  let root = process.cwd()

  return {
    name: 'shibei:dev-api',
    apply: 'serve',

    configResolved(config) {
      root = config.root

      // 服务端配置仅注入 process.env，不暴露到客户端 import.meta.env。
      const fileEnv = loadEnv(config.mode, config.envDir ?? root, '')
      for (const [name, value] of Object.entries(fileEnv)) {
        if (process.env[name] === undefined) process.env[name] = value
      }

      const missing = missingServerEnv()
      config.logger.warn(
        missing.length > 0
          ? `[拾贝] 缺少服务端环境变量：${missing.join('、')}。` +
              `\n         本地开发请复制 .env.example 为 .env.local 并填好，` +
              `\n         APP_ACCESS_KEY 直接填访问密钥；也可以运行 npm run secrets 生成随机值。`
          : `[拾贝] 服务端环境变量已就绪，/api 处理函数将在本进程内运行。`,
      )
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '/'
        if (url !== '/api' && !url.startsWith('/api/')) return next()

        const pathname = url.split('?')[0] ?? '/api'
        const segments = pathname.replace(/^\/api\/?/, '').split('/').filter((s) => s !== '')

        const notFound = (): void => {
          res.statusCode = 404
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ error: '接口不存在', code: 'not_found' }))
        }

        // 拒绝内部模块路径，防止服务端源码被静态中间件返回。
        if (segments.some((s) => s.startsWith('_'))) return notFound()

        const resolved = resolveIn(path.join(root, 'api'), segments)
        if (!resolved) return notFound()
        const file = resolved.file

        void (async () => {
          try {
            const mod = (await server.ssrLoadModule(toModuleId(file))) as { default?: unknown }
            const handler = mod.default
            if (typeof handler !== 'function') {
              res.statusCode = 500
              res.setHeader('content-type', 'application/json; charset=utf-8')
              res.end(
                JSON.stringify({
                  error: `[dev-api] ${path.relative(root, file)} 没有导出默认处理函数`,
                }),
              )
              return
            }

            const augmented = req as IncomingMessage & Record<string, unknown>
            // 路径参数独立保存，防止查询串覆盖资源 ID。
            augmented.params = resolved.params
            augmented.query = parseQuery(url)
            augmented.cookies = parseCookies(req.headers.cookie)
            augmented.body = await readBody(req)

            await (handler as (r: unknown, s: unknown) => unknown)(augmented, res)
          } catch (err) {
            server.ssrFixStacktrace?.(err as Error)
            server.config.logger.error(
              `[dev-api] ${path.relative(root, file)} 执行失败\n${String(err)}`,
            )
            if (!res.headersSent) {
              res.statusCode = 500
              res.setHeader('content-type', 'application/json; charset=utf-8')
            }
            if (!res.writableEnded) {
              res.end(JSON.stringify({ error: '本地 API 执行失败' }))
            }
          }
        })()
      })
    },
  }
}
