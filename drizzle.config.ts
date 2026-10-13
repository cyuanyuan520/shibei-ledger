/** Drizzle 配置读取本地环境变量。 */
import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')

/** 迁移优先使用直连地址，与应用运行时的 pooler 地址分开。 */
const migrationUrl =
  process.env.MIGRATION_DATABASE_URL ??
  process.env.DATABASE_URL_UNPOOLED ??
  process.env.DATABASE_URL

if (!migrationUrl) {
  throw new Error(
    '缺少数据库连接地址。请配置 .env.local，或运行 neon link 获取配置。',
  )
}

export default defineConfig({
  schema: './db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: migrationUrl },
  strict: true,
  verbose: true,
})
