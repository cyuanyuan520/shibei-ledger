/**
 * 幂等的预置数据写入。
 *
 *   npm run db:seed        （通常不需要单独跑，npm run db:setup 会带上它）
 *
 * 幂等的含义是「跑第二遍不产生变化」，而不是「跑第二遍不报错」。
 * 实现上先读一次现状，再只写真正缺失或真正不同的行 ——
 * 重复执行的代价是 4 次查询 + 0 次写入，而不是 100 次 upsert。
 *
 * ── 匹配靠 seedKey，不靠 name ──
 * 这是本文件最重要的一条。按名字匹配时，用户把「餐饮」改名为「吃饭」会让 seed
 * 认为「餐饮」缺失，于是重新创建它，连同 10 个子目一起 —— 用户平白多出 11 条幽灵数据。
 * 用稳定的 seedKey 匹配后，改名只是一次普通的名字变更，seed 完全不受影响。
 *
 * ── seed 只做两件事 ──
 *   1. 补齐缺失的预置项
 *   2. 对齐图标与排序
 * 它**绝不**碰 name、archived_at、initial_balance_cents —— 那些是用户的领地。
 * 换句话说：seed 只负责「东西齐不齐、整不整齐」，不负责「把用户的选择改回去」。
 */
import { existsSync } from 'node:fs'
import { eq, isNotNull } from 'drizzle-orm'
import { db, sql } from '../api/_lib/db.ts'
import {
  ACCOUNTS,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  childKey,
  type SeedCategory,
} from './seed-data.ts'
import { accounts, categories } from './schema.ts'

// ESM 会先求值完所有 import，但下面的数据库访问都是延迟的（env 在真正读到时才取），
// 所以放在这里仍然赶在第一次查询之前。npm run db:seed 的 cwd 就是项目根目录。
if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  process.loadEnvFile('.env.local')
}

interface Counters {
  inserted: number
  updated: number
}

// ---------------------------------------------------------------------------

async function seedAccounts(): Promise<Counters> {
  const existing = await db()
    .select({
      id: accounts.id,
      seedKey: accounts.seedKey,
      icon: accounts.icon,
      sortOrder: accounts.sortOrder,
      archivedAt: accounts.archivedAt,
    })
    .from(accounts)
    .where(isNotNull(accounts.seedKey))

  const byKey = new Map(existing.map((row) => [row.seedKey, row]))
  const counters: Counters = { inserted: 0, updated: 0 }

  for (const [index, seed] of ACCOUNTS.entries()) {
    const sortOrder = (index + 1) * 10
    const current = byKey.get(seed.key)

    if (!current) {
      await db().insert(accounts).values({
        name: seed.name,
        kind: seed.kind,
        icon: seed.icon,
        seedKey: seed.key,
        sortOrder,
      })
      counters.inserted += 1
      continue
    }

    // 图标与排序由 seed 维护；名称与初始余额属于用户，绝不覆写。
    // 归档状态也不动 —— 用户归档了它，说明他不想在日常视图里看到它。
    if (current.icon !== seed.icon || current.sortOrder !== sortOrder) {
      await db()
        .update(accounts)
        .set({ icon: seed.icon, sortOrder, updatedAt: new Date() })
        .where(eq(accounts.id, current.id))
      counters.updated += 1
    }
  }

  return counters
}

// ---------------------------------------------------------------------------

async function seedCategories(): Promise<Counters> {
  const existing = await db()
    .select({
      id: categories.id,
      seedKey: categories.seedKey,
      icon: categories.icon,
      sortOrder: categories.sortOrder,
    })
    .from(categories)
    .where(isNotNull(categories.seedKey))

  const byKey = new Map(existing.map((row) => [row.seedKey, row]))
  const counters: Counters = { inserted: 0, updated: 0 }

  async function sync(seeds: readonly SeedCategory[], kind: 'expense' | 'income'): Promise<void> {
    for (const [rootIndex, seed] of seeds.entries()) {
      const rootSort = (rootIndex + 1) * 10
      let rootId: string

      const currentRoot = byKey.get(seed.key)
      if (currentRoot) {
        rootId = currentRoot.id
        if (currentRoot.icon !== seed.icon || currentRoot.sortOrder !== rootSort) {
          await db()
            .update(categories)
            .set({ icon: seed.icon, sortOrder: rootSort })
            .where(eq(categories.id, currentRoot.id))
          counters.updated += 1
        }
      } else {
        const [created] = await db()
          .insert(categories)
          .values({
            kind,
            name: seed.name,
            icon: seed.icon,
            seedKey: seed.key,
            sortOrder: rootSort,
            isSystem: true,
          })
          .returning({ id: categories.id })
        if (!created) continue
        rootId = created.id
        byKey.set(seed.key, {
          id: created.id,
          seedKey: seed.key,
          icon: seed.icon,
          sortOrder: rootSort,
        })
        counters.inserted += 1
      }

      for (const [childIndex, [childName, childKeyPart]] of seed.children.entries()) {
        const key = childKey(seed.key, childKeyPart)
        if (byKey.has(key)) continue

        const childSort = (childIndex + 1) * 10
        const [created] = await db()
          .insert(categories)
          .values({
            // 父 id 用**当前**的 rootId：父若被改名，子目仍然挂在正确的那一行上
            parentId: rootId,
            kind,
            name: childName,
            seedKey: key,
            sortOrder: childSort,
            isSystem: true,
          })
          .returning({ id: categories.id })

        if (created) {
          byKey.set(key, { id: created.id, seedKey: key, icon: null, sortOrder: childSort })
          counters.inserted += 1
        }
      }
    }
  }

  await sync(EXPENSE_CATEGORIES, 'expense')
  await sync(INCOME_CATEGORIES, 'income')

  return counters
}

// ---------------------------------------------------------------------------

/**
 * 让优化器知道真实的行数分布。
 *
 * 不是可有可无的收尾：seed 之后没人 ANALYZE 的话，accounts 表的行数估计
 * 会停留在默认值上，而我们的余额推导 SQL 又依赖它选计划。
 * 纯统计信息，不碰任何业务数据。
 */
async function analyze(): Promise<void> {
  await sql()`analyze accounts, categories, transactions, recurring_rules, budgets`
}

const accountCounters = await seedAccounts()
const categoryCounters = await seedCategories()
await analyze()

const inserted = accountCounters.inserted + categoryCounters.inserted
const updated = accountCounters.updated + categoryCounters.updated

console.log('')
console.log(`  账户    新增 ${accountCounters.inserted}  更新 ${accountCounters.updated}`)
console.log(`  分类    新增 ${categoryCounters.inserted}  更新 ${categoryCounters.updated}`)
console.log('')
console.log(
  inserted === 0 && updated === 0
    ? '  预置数据已是最新，本次没有写入。'
    : `  完成：新增 ${inserted} 条，更新 ${updated} 条。`,
)
console.log('')

process.exit(0)
