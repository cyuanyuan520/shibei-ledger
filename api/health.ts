/**
 * GET /api/health — 部署自检。
 *
 * 自部署时最常见的失败是「环境变量没配好」和「连接串写错」。
 * 这个接口把两类问题分开回答，让部署者一眼看出该去改哪里。
 *
 * 公开（auth: false），因为部署失败时往往连登录都进不去 ——
 * 把自检锁在门后等于在最需要它的时候把它关掉。
 * 代价是它会暴露「缺哪个变量名」和「数据库通不通」，这对一个
 * 只有部署者知道地址的个人实例是可接受的。
 *
 * 结果做 12 秒内存缓存：Neon 的 scale-to-zero 会让每次 ping 都唤醒计算实例，
 * 而自检可能被监控频繁轮询。缓存能把「监控把数据库一直叫醒」这件事挡掉。
 */
import { isAuthenticated } from './_lib/auth.ts'
import { sql } from './_lib/db.ts'
import { json, route } from './_lib/route.ts'

const DB_PING_TTL_MS = 12_000

let cachedPing: { at: number; ok: boolean } | undefined

function missingEnvVars(): string[] {
  return ['DATABASE_URL', 'APP_ACCESS_KEY_HASH', 'SESSION_SECRET'].filter(
    (name) => !process.env[name]?.trim(),
  )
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
        accessConfigured: !missing.includes('APP_ACCESS_KEY_HASH'),
        authenticated: await isAuthenticated(req),
      })
    },
  },
  { auth: false },
)
