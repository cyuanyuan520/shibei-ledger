/** 公开部署自检，仅返回缺失配置名与连接状态；数据库探测缓存 12 秒。 */
import { isAuthenticated } from './_lib/auth.ts'
import { sql } from './_lib/db.ts'
import { json, route } from './_lib/route.ts'

const DB_PING_TTL_MS = 12_000

let cachedPing: { at: number; ok: boolean } | undefined

/** 访问密钥明文与旧版哈希二者其一即可，缺失才算未配置。 */
function missingEnvVars(): string[] {
  const missing: string[] = []
  if (!process.env.DATABASE_URL?.trim()) missing.push('DATABASE_URL')
  if (!process.env.SESSION_SECRET?.trim()) missing.push('SESSION_SECRET')
  if (
    !process.env.APP_ACCESS_KEY?.trim() &&
    !process.env.APP_ACCESS_KEY_HASH?.trim()
  ) {
    missing.push('APP_ACCESS_KEY')
  }
  return missing
}

async function pingDatabase(): Promise<boolean> {
  const now = Date.now()
  if (cachedPing && now - cachedPing.at < DB_PING_TTL_MS) return cachedPing.ok

  try {
    await sql()`select 1`
    cachedPing = { at: now, ok: true }
    return true
  } catch (err) {
    console.error('[health] 数据库连接失败:', err)
    cachedPing = { at: now, ok: false }
    return false
  }
}

export default route(
  {
    GET: async (req, res) => {
      const missing = missingEnvVars()

      let database: 'ok' | 'error' | 'skipped' = 'skipped'
      if (!missing.includes('DATABASE_URL')) {
        database = (await pingDatabase()) ? 'ok' : 'error'
      }

      const ready = missing.length === 0 && database === 'ok'

      json(res, ready ? 200 : 503, {
        ready,
        database,
        missingEnvVars: missing,
        accessConfigured: !missing.includes('APP_ACCESS_KEY'),
        authenticated: await isAuthenticated(req),
      })
    },
  },
  { auth: false },
)
