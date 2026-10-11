/**
 * 数据库客户端。
 *
 * 用 `@neondatabase/serverless` 的 HTTP 驱动：Serverless 环境下无需连接池、
 * 无 TCP 握手开销。因此 DATABASE_URL 必须指向 pooler 主机名。
 *
 * 延迟创建：导入本模块不应因为缺少环境变量而崩掉，配置问题要变成可读的响应。
 */
import { neon } from '@neondatabase/serverless'
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http'
import { databaseUrl } from './env.ts'

type Sql = ReturnType<typeof neon>
type Database = NeonHttpDatabase<Record<string, never>>

let cachedSql: Sql | undefined
let cachedDb: Database | undefined

/** 原生 SQL 标签模板，用于健康检查等场景 */
export function sql(): Sql {
  cachedSql ??= neon(databaseUrl())
  return cachedSql
}

/** Drizzle 实例。Phase 2 会把 schema 接进来以获得类型安全查询。 */
export function db(): Database {
  cachedDb ??= drizzle(sql())
  return cachedDb
}

/** 供测试或热重载使用 */
export function resetDbClients(): void {
  cachedSql = undefined
  cachedDb = undefined
}
