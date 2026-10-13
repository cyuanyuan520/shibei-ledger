/** 延迟创建 Neon HTTP 客户端；运行时使用 pooler 地址，多语句原子写入使用 batch。 */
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

/** 沿 cause 链读取 SQLSTATE，兼容 Drizzle 包装的驱动错误。 */
export function pgErrorCode(err: unknown): string | undefined {
  let current: unknown = err

  for (let depth = 0; depth < 5 && current != null; depth += 1) {
    if (typeof current !== 'object') return undefined

    const code = (current as { code?: unknown }).code
    // SQLSTATE 前两位须为数字，避免误识别 Node errno。
    if (typeof code === 'string' && /^[0-9]{2}[0-9A-Z]{3}$/.test(code)) return code

    current = (current as { cause?: unknown }).cause
  }

  return undefined
}

/** 同时识别 RESTRICT 与 NO ACTION 的引用约束错误。 */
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
