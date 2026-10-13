/** 通过 WebSocket 事务执行迁移，记录表与哈希算法兼容 Drizzle。 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { Pool } from '@neondatabase/serverless'

const ROOT = path.resolve(import.meta.dirname, '..')
const MIGRATIONS_DIR = path.join(ROOT, 'drizzle')
const JOURNAL = path.join(MIGRATIONS_DIR, 'meta', '_journal.json')

if (!process.env.DATABASE_URL && existsSync(path.join(ROOT, '.env.local'))) {
  process.loadEnvFile(path.join(ROOT, '.env.local'))
}

/** DDL 优先使用直连地址，未配置时回退到运行时连接地址。 */
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL

if (!url) {
  console.error('\n  找不到数据库连接串。请在 .env.local 里设置 DATABASE_URL，')
  console.error('  或运行 `neon link` 让 Neon 自动拉取变量。\n')
  process.exit(1)
}

if (!existsSync(JOURNAL)) {
  console.error(`\n  找不到 ${path.relative(ROOT, JOURNAL)}。请先运行 npm run db:generate。\n`)
  process.exit(1)
}

/** WebSocket 连接支持迁移所需的多语句事务。 */
const pool = new Pool({ connectionString: url })

/** @typedef {{ idx: number, when: number, tag: string }} JournalEntry */

/** @type {{ entries: JournalEntry[] }} */
const journal = JSON.parse(readFileSync(JOURNAL, 'utf8'))

if (journal.entries.length === 0) {
  console.log('\n  还没有任何迁移文件。先运行 npm run db:generate。\n')
  await pool.end()
  process.exit(0)
}

const client = await pool.connect()

async function finish(code) {
  client.release()
  await pool.end()
  process.exit(code)
}

// 记账表：与 drizzle 的形状一致
await client.query('create schema if not exists "drizzle"')
await client.query(`
  create table if not exists "drizzle"."__drizzle_migrations" (
    id serial primary key,
    hash text not null,
    created_at bigint
  )
`)

const appliedResult = await client.query('select hash from "drizzle"."__drizzle_migrations"')
const appliedHashes = new Set(appliedResult.rows.map((row) => row.hash))

/**
 * 使用迁移文件的 SHA-256 与 Drizzle 记录保持兼容。
 * @param {string} content
 * @returns {string}
 */
function hashOf(content) {
  return createHash('sha256').update(content).digest('hex')
}

let executed = 0

for (const entry of [...journal.entries].sort((a, b) => a.idx - b.idx)) {
  const file = path.join(MIGRATIONS_DIR, `${entry.tag}.sql`)

  if (!existsSync(file)) {
    console.error(`\n  迁移文件缺失：${entry.tag}.sql`)
    console.error('  meta/_journal.json 里有记录但文件不在，请重新运行 npm run db:generate。\n')
    await finish(1)
  }

  const content = readFileSync(file, 'utf8')
  const hash = hashOf(content)

  if (appliedHashes.has(hash)) {
    console.log(`  ${entry.tag}  已应用`)
    continue
  }

  const statements = content
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

  if (statements.length === 0) {
    console.log(`  ${entry.tag}  空迁移，跳过`)
    continue
  }

  if (!/^[0-9a-f]{64}$/.test(hash) || !Number.isSafeInteger(entry.when)) {
    console.error(`\n  迁移 ${entry.tag} 的哈希或时间戳不合法，已中止。\n`)
    await finish(1)
  }

  // DDL 与迁移记录在同一事务提交。
  try {
    await client.query('begin')
    // 逐条执行，便于定位失败语句。
    for (const statement of statements) await client.query(statement)
    await client.query(
      'insert into "drizzle"."__drizzle_migrations" (hash, created_at) values ($1, $2)',
      [hash, entry.when],
    )
    await client.query('commit')
  } catch (err) {
    await client.query('rollback').catch(() => {})
    const detail = err instanceof Error ? err.message : String(err)
    console.error(`\n  迁移 ${entry.tag} 失败（已回滚，数据库未改变）：`)
    console.error(`  ${detail}\n`)
    await finish(1)
  }

  console.log(`  ${entry.tag}  已应用（${statements.length} 条语句）`)
  executed += 1
}

console.log('')
console.log(executed === 0 ? '  数据库已是最新，没有需要执行的迁移。' : `  完成：应用了 ${executed} 份迁移。`)
console.log('')

// 顺手看一眼有哪些迁移文件没进 journal（手工删改过 meta 时的常见症状）
const onDisk = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql'))
const inJournal = new Set(journal.entries.map((e) => `${e.tag}.sql`))
const orphans = onDisk.filter((f) => !inJournal.has(f))
if (orphans.length > 0) {
  console.log(`  注意：这些迁移文件不在 meta/_journal.json 里，不会被应用：${orphans.join('、')}`)
  console.log('')
}

await finish(0)
