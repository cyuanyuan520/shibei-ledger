/**
 * 数据库客户端。
 *
 * 用 `@neondatabase/serverless` 的 HTTP 驱动：Serverless 环境下无需连接池、
 * 无 TCP 握手开销。因此运行时用的 DATABASE_URL 必须指向 pooler 主机名。
 *
 * 延迟创建：导入本模块不应因为缺少环境变量而崩掉，配置问题要变成可读的响应。
 *
 * **不支持 `db.transaction()`** —— neon-http 驱动会直接抛
 * "No transactions support in neon-http driver"。多语句写入一律用
 * `db.batch([...])`：它在单次 HTTP 请求内原子执行，足够覆盖转账、
 * 周期记账补生成、账户重算这些场景，且不必引入连接生命周期管理。
 */
import { neon } from '@neondatabase/serverless'
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http'
import { schema } from '../../db/schema.ts'
import { databaseUrl } from './env.ts'

type Sql = ReturnType<typeof neon>
type Database = NeonHttpDatabase<typeof schema>

let cachedSql: Sql | undefined
let cachedDb: Database | undefined

/** 原生 SQL 标签模板，用于需要手写聚合的查询（如账户余额推导） */
export function sql(): Sql {
  cachedSql ??= neon(databaseUrl())
  return cachedSql
}

/** Drizzle 实例（带 schema，故有 db.query.* 的类型推导） */
export function db(): Database {
  cachedDb ??= drizzle(sql(), { schema })
  return cachedDb
}

/** 供测试或热重载使用 */
export function resetDbClients(): void {
  cachedSql = undefined
  cachedDb = undefined
}

/**
 * 从异常里取出 Postgres 的 SQLSTATE 错误码。
 *
 * 必须沿着 cause 链找：Drizzle 把驱动抛出的原始错误包在 `DrizzleQueryError` 里，
 * 所以 `err.code` 永远是 undefined，真正的码在 `err.cause.code` 上。
 * 不这样做的直接后果是「外键约束明明拦下了删除，却返回 500 而不是 409」。
 */
export function pgErrorCode(err: unknown): string | undefined {
  let current: unknown = err

  for (let depth = 0; depth < 5 && current != null; depth += 1) {
    if (typeof current !== 'object') return undefined

    const code = (current as { code?: unknown }).code
    // SQLSTATE 的精确形状：两位数字 + 三位大写字母/数字。
    // 不能写成宽松的 /^[0-9A-Z]{5}$/ —— Node 的 errno 码（EPERM / EBUSY / EFBIG）
    // 恰好也是五位，会被误当成数据库凭错误码。
    if (typeof code === 'string' && /^[0-9]{2}[0-9A-Z]{3}$/.test(code)) return code

    current = (current as { cause?: unknown }).cause
  }

  return undefined
}

/**
 * 「想删的东西还在被引用」。
 *
 * 必须同时认两个 SQLSTATE：`23001`（restrict_violation）与 `23503`
 * （foreign_key_violation）。这不是保险，而是必需 ——
 * 声明为 `ON DELETE RESTRICT` 的约束抛的是 23001，只有 `NO ACTION` 才抛 23503。
 * 只认后者的话，约束确实拦下了删除，对外却是 500。
 *（实测发现：只有打真实数据库的集成测试会暴露这个差别。）
 */
export function isReferenceViolation(err: unknown): boolean {
  const code = pgErrorCode(err)
  return code === '23001' || code === '23503'
}

/** 唯一约束违例：同级重名 */
export function isUniqueViolation(err: unknown): boolean {
  return pgErrorCode(err) === '23505'
}

/** CHECK 约束违例：写入了不满足形态要求的数据 */
export function isCheckViolation(err: unknown): boolean {
  return pgErrorCode(err) === '23514'
}
