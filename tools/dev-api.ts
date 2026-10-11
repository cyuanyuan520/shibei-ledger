/**
 * 本地开发时的 API 运行时。
 *
 * 把 `api/**\/*.ts` 里那些「(req, res) => void」的 Vercel 风格处理函数挂到
 * Vite dev server 上，于是 `npm run dev` 一条命令就能前后端联调，
 * 不需要 vercel CLI、不需要第二个端口、也不需要代理配置。
 *
 * 设计约束（与线上一致性）：
 *   只有标准 Node `http` 能力会被注入 —— req.query / req.body / req.cookies。
 *   处理函数里禁止使用 `res.json()`、`res.status()` 这类 Vercel 专有 helper，
 *   统一走 `api/_lib/http.ts` 里的封装。这样本地与线上行为完全一致。
 *
 * 文件路由规则对齐 Vercel：支持 `xxx.ts`、`xxx/index.ts`、`[param].ts`、
 * `[param]/index.ts` 与 `[...slug]` 捕获全段；动态段会合并进 req.query。
 */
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

/**
 * 把路径段解析成 api/ 下的文件，同时收集动态段的参数。
 *
 * 优先级：精确目录 → 精确文件（仅末段）→ `[param]` 动态段 → `[...slug]` 捕获全段。
 * 这个顺序很重要：静态路由必须永远胜过动态路由，否则
 * `api/transactions/stats.ts` 会被 `api/transactions/[id].ts` 抢走。
 */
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

  // `[param]`：单个路径段。
  // 文件名要先去掉 `.ts` 再匹配 —— 拿 `[id].ts` 去匹配 `^\[[\w]+\]$` 永远不会命中，
  // 而症状是「路由明明存在却返回 404」，很难一眼看出来。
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

/** 缺失任一变量，服务端就只能返回 500 —— 早点在终端里说出来比让用户看白屏好 */
const REQUIRED_SERVER_ENV = ['DATABASE_URL', 'APP_ACCESS_KEY_HASH', 'SESSION_SECRET'] as const

export function devApi(): Plugin {
  let root = process.cwd()

  return {
    name: 'shibei:dev-api',
    apply: 'serve',

    configResolved(config) {
      root = config.root

      // 把 .env.local / .env 注入 process.env，供 api/ 下的处理函数读取。
      //
      // 为什么不用 Vite 默认行为：Vite 只会把 VITE_ 前缀的变量交给客户端，
      // 而服务端代码需要的是 DATABASE_URL 这类不该带前缀的变量。
      //
      // 为什么空前缀是安全的：Vite 在框架层就拒绝空前缀进入 envPrefix
      //（会直接抛错），且 config.env 的解析时机早于任何 configResolved，
      // 所以这次写入只影响 process.env，不会进入 import.meta.env。
      const fileEnv = loadEnv(config.mode, config.envDir ?? root, '')
      for (const [name, value] of Object.entries(fileEnv)) {
        if (process.env[name] === undefined) process.env[name] = value
      }

      const missing = REQUIRED_SERVER_ENV.filter((name) => !process.env[name]?.trim())
      config.logger.warn(
        missing.length > 0
          ? `[拾贝] 缺少服务端环境变量：${missing.join('、')}。` +
              `\n         本地开发请复制 .env.example 为 .env.local 并填好，` +
              `\n         或直接运行 npm run secrets 生成密钥。`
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

        // 以 `_` 开头的路径段是内部模块，Vercel 不会为其建立路由。
        // 这里必须同样拒掉：否则 GET /api/_lib/auth.ts 会把服务端源码
        // 交给 Vite 的静态中间件直接返回（配合 host:true 就是局域网源码泄露）。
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
            // 路由参数与查询串**分开保存**，不混成一个袋子。
            // 合并的话 ?id= 会盖掉路径里的 id，而 Vercel 的优先级恰好相反 ——
            // 那就成了「本地删 A、线上删 B」这类最难查的分叉。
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
