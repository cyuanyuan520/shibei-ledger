/** 按 seedKey 补齐预置项并同步图标、排序，不覆盖名称、归档状态或初始余额。 */
import { existsSync } from 'node:fs'
import { eq, isNotNull } from 'drizzle-orm'
import { db, sql } from '../server/_lib/db.ts'
import {
  ACCOUNTS,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  childKey,
  type SeedCategory,
} from './seed-data.ts'
import { accounts, categories } from './schema.ts'

// 配置在首次延迟数据库读取前载入。
if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  process.loadEnvFile('.env.local')
}

interface Counters {
  inserted: number
  updated: number
}

// 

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

    // 仅同步图标与排序，保留用户字段和归档状态。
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

// 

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
            // 父 id 用当前的 rootId：父若被改名，子目仍然挂在正确的那一行上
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

// 

/** 刷新查询优化器统计信息，不修改业务数据。 */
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
