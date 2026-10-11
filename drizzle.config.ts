/**
 * drizzle-kit 配置。
 *
 * 第一行是必需的，不是保险：drizzle-kit 不会自动读 .env 文件，
 * 而且即使读了也只认 `.env` —— 本项目的约定是 `.env.local`（见 .env.example）。
 * 缺了它，`npm run db:*` 会以一个「DATABASE_URL 缺失」的报错失败，
 * 而那个报错完全指不到真正的原因。
 */
import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')

/**
 * 连接串的选择。
 *
 * 实测结论（与直觉相反，所以写清楚）：drizzle-kit 的 migrate **用直连串才跑得通**，
 * 即 `DATABASE_URL_UNPOOLED`（主机名不带 `-pooler`）。
 * 换成 pooled 串后，drizzle-kit 会以退出码 1 结束，却**一个字都不打印**：
 * spinner 转完就停，既不建表也不报错，只能靠 `information_schema` 反查才知道没执行。
 *
 * 运行时的应用代码则相反 —— `@neondatabase/serverless` 的 HTTP 驱动要 pooled 串。
 * 两者用不同的变量，不要合并。
 *
 * `neon link` 会把两个变量都写进 .env.local，所以缺省值直接可用。
 */
const migrationUrl =
  process.env.MIGRATION_DATABASE_URL ??
  process.env.DATABASE_URL_UNPOOLED ??
  process.env.DATABASE_URL

if (!migrationUrl) {
  throw new Error(
    '找不到数据库连接串。请在 .env.local 里设置 DATABASE_URL（运行时用，必须带 -pooler），' +
      '或运行 `neon link` 让 Neon 自动拉取变量（它会同时写入 DATABASE_URL_UNPOOLED 供迁移使用）。',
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
