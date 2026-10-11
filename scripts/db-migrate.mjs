/**
 * 执行迁移。
 *
 *   npm run db:migrate
 *
 * ── 为什么不用 `drizzle-kit migrate` ──
 * 在本项目的实际环境里（Windows + Neon 的 HTTP 驱动），它会在打印完
 * 「Using '@neondatabase/serverless' driver」之后，以**退出码 1** 结束，
 * 而**一个字都不打印**：spinner 转完就停，既不建表也不报错。
 * 只能靠反查 information_schema 才知道它什么都没做。
 *
 * 迁移文件的 SQL 本身是正确的 —— 实测「把全部语句放进一个事务里执行」成功。
 * 所以这里只把「执行 + 记账」这一段自己实现：约一百行，行为可预期，报错可见。
 * 迁移文件仍然由 `npm run db:generate`（drizzle-kit）生成，那部分工作得很好。
 *
 * 记账表的结构与哈希算法与 drizzle 保持一致，将来若切回 drizzle-kit，
 * 它仍然认得这些记录，不会重复执行。
 */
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

/**
 * 写入迁移记录需要一条能执行 DDL 的连接。
 * 用直连串（unpooled）—— DDL 走连接池容易踩到会话状态问题；
 * 没有的话退回 DATABASE_URL，在 Neon 上也能工作。
 */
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

/**
 * ── 为什么用 WebSocket 的 Pool 而不是 HTTP 的 neon() ──
 * 这是本次排查最关键的发现：HTTP 驱动**一次只能发一条语句**，
 * 而 `sql.unsafe(多语句字符串)` 不会报错，只是**静默不执行**。
 * 这就是 drizzle-kit 的 migrate 为什么会「退出码 1 但一个字不打印」——
 * 它的迁移器把多条语句当一个请求发出去，对方不执行，它自己也看不到错误。
 *
 * 换句话说：迁移这种事需要真正的事务，而只有 WebSocket 连接才提供。
 * 运行时仍然用 HTTP 驱动（无连接开销，更适合 Serverless），两者互不影响。
 */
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

// ── 记账表：与 drizzle 的形状一致 ────────────────────────────────────────────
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
 * 与 drizzle 相同的哈希算法：整份文件内容的 sha256。
 * 保持一致是为了将来切回 drizzle-kit 时它认得这些记录，不会重复执行。
 *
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

  // 真事务：DDL 与迁移记录一起提交。
  // 半截的 DDL 是最难收拾的状态 —— 表建了一半，而迁移记录说没跑过。
  try {
    await client.query('begin')
    // 逐条发送。HTTP 驱动一次只认一条，WebSocket 虽然可以发多语句，
    // 但逐条发才能知道**具体哪一条**出错。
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
