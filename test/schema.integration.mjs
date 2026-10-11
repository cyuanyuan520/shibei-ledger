/**
 * 数据库约束的契约测试：直连 Neon，绕过 API。
 *
 *   APP_ACCESS_KEY 不需要；只要 .env.local 里有 DATABASE_URL 就会跑
 *
 * 为什么要单独测一层：应用层校验给的是可读报错，数据库约束给的是
 * 「无论如何都不可能写进去」。后者只有在真库里尝试写入才能验证 ——
 * 而它恰恰是最容易被无意破坏的东西（改列类型、加迁移、放宽 CHECK）。
 *
 * 所有用例都在自清理的前提下执行，且只写临时数据。
 *
 * 日期一律用 2099 —— 不是随手写的：`npm run test:e2e` 会同时跑
 * data.integration.mjs（打当月），如果两个文件撞在同一个月份里，
 * 直连数据库插入的临时流水会污染数据层的月度合计，症状是
 * 「汇总与列表的合计不一致」这种看起来像业务 bug 的假警报。
 */
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { existsSync } from 'node:fs'

if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  process.loadEnvFile('.env.local')
}

const hasDb = Boolean(process.env.DATABASE_URL)
const skip = hasDb ? false : '未设置 DATABASE_URL，跳过数据库约束测试'

let sql
const cleanup = { transactions: [], categories: [], accounts: [], rules: [] }

/** 断言某条 SQL 会被数据库拒绝，并返回 SQLSTATE */
async function rejects(query) {
  try {
    await query
    return null
  } catch (err) {
    let cur = err
    for (let d = 0; d < 5 && cur; d += 1) {
      if (typeof cur.code === 'string' && /^[0-9]{2}[0-9A-Z]{3}$/.test(cur.code)) return cur.code
      cur = cur.cause
    }
    return 'unknown'
  }
}

before(async () => {
  if (skip) return
  const { neon } = await import('@neondatabase/serverless')
  sql = neon(process.env.DATABASE_URL)
})

after(async () => {
  if (skip || !sql) return
  for (const id of cleanup.transactions) await sql`delete from transactions where id = ${id}`
  for (const id of cleanup.categories) await sql`delete from categories where id = ${id}`
  for (const id of cleanup.accounts) await sql`delete from accounts where id = ${id}`
  for (const id of cleanup.rules) await sql`delete from recurring_rules where id = ${id}`
})

describe('枚举约束', { skip }, () => {
  test('transactions.kind 只接受三种取值', async () => {
    const [account] = await sql`
      insert into accounts (name, kind, seed_key)
      values (${`tmp-${Date.now()}`}, 'cash', null) returning id
    `
    cleanup.accounts.push(account.id)

    const code = await rejects(sql`
      insert into transactions (kind, amount_cents, occurred_on, account_id)
      values ('foo', 100, '2099-01-11', ${account.id})
    `)
    assert.equal(code, '23514', '枚举守卫失效：kind=foo 被写进去了')
  })

  test('accounts.kind 与 categories.kind 同样受约束', async () => {
    assert.equal(
      await rejects(sql`insert into accounts (name, kind) values ('x', 'bogus')`),
      '23514',
    )
    assert.equal(
      await rejects(sql`insert into categories (kind, name) values ('bogus', 'x')`),
      '23514',
    )
  })
})

describe('流水形态约束', { skip }, () => {
  let cash
  let debit

  before(async () => {
    if (skip) return
    const rows = await sql`
      insert into accounts (name, kind)
      values (${`tmp-a-${Date.now()}`}, 'cash'), (${`tmp-b-${Date.now()}`}, 'debit')
      returning id
    `
    cash = rows[0].id
    debit = rows[1].id
    cleanup.accounts.push(cash, debit)
  })

  test('金额必须为正（方向由 kind 表达）', async () => {
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, account_id)
        values ('expense', 0, '2099-01-11', ${cash})
      `),
      '23514',
    )
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, account_id)
        values ('expense', -100, '2099-01-11', ${cash})
      `),
      '23514',
    )
  })

  test('转账必须有两个不同的账户', async () => {
    // 同账户
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, account_id, to_account_id)
        values ('transfer', 100, '2099-01-11', ${cash}, ${cash})
      `),
      '23514',
    )
    // 缺转出账户
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, to_account_id)
        values ('transfer', 100, '2099-01-11', ${debit})
      `),
      '23514',
    )
    // 缺转入账户
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, account_id)
        values ('transfer', 100, '2099-01-11', ${cash})
      `),
      '23514',
    )
  })

  test('非转账不能带转入账户', async () => {
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, account_id, to_account_id)
        values ('expense', 100, '2099-01-11', ${cash}, ${debit})
      `),
      '23514',
    )
  })
})

describe('引用完整性', { skip }, () => {
  test('账户被流水引用时不能删除（RESTRICT 抛 23001）', async () => {
    const [account] = await sql`
      insert into accounts (name, kind) values (${`tmp-restrict-${Date.now()}`}, 'cash') returning id
    `
    const [txn] = await sql`
      insert into transactions (kind, amount_cents, occurred_on, account_id)
      values ('expense', 100, '2099-01-11', ${account.id}) returning id
    `
    cleanup.transactions.push(txn.id)

    // 必须是 23001（restrict_violation）—— 只认 23503 的代码会把这里判成未预期错误
    assert.equal(await rejects(sql`delete from accounts where id = ${account.id}`), '23001')

    await sql`delete from transactions where id = ${txn.id}`
    await sql`delete from accounts where id = ${account.id}`
  })

  test('流水不能引用不存在的分类', async () => {
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, category_id)
        values ('expense', 100, '2099-01-11', '00000000-0000-4000-8000-000000000000')
      `),
      '23503',
    )
  })
})

describe('周期记账的幂等保证', { skip }, () => {
  test('「每月」但没说几号的规则存不进去', async () => {
    // 少了这条约束，补生成时 `dayOfMonth ?? startsOn 的日` 会静默地
    // 把规则理解成「每月 startsOn 那天」—— 用户以为自己没选日期，
    // 界面上却出现了一个日期。
    assert.equal(
      await rejects(sql`
        insert into recurring_rules (kind, amount_cents, frequency, starts_on)
        values ('expense', 100, 'monthly', '2099-01-01')
      `),
      '23514',
    )
  })

  test('「每周」但没说星期几的规则也存不进去', async () => {
    assert.equal(
      await rejects(sql`
        insert into recurring_rules (kind, amount_cents, frequency, starts_on)
        values ('expense', 100, 'weekly', '2099-01-01')
      `),
      '23514',
    )
  })

  test('每天 / 每年不需要额外的「哪一天」', async () => {
    // 它们的锚点就是 starts_on 本身，强制要求 day_of_month 反而是错的
    const rows = await sql`
      insert into recurring_rules (kind, amount_cents, frequency, starts_on)
      values ('expense', 100, 'daily', '2099-01-01'),
             ('expense', 100, 'yearly', '2099-01-01')
      returning id
    `
    for (const row of rows) cleanup.rules.push(row.id)
    assert.equal(rows.length, 2)
  })

  test('同一条规则同一天不可能生成两笔', async () => {
    // ★ day_of_month 是必需的：recurring_schedule_complete 这条 CHECK
    //   要求「每月重复」必须说明是几号。
    const [rule] = await sql`
      insert into recurring_rules (kind, amount_cents, frequency, day_of_month, starts_on)
      values ('expense', 100, 'monthly', 5, '2099-01-01') returning id
    `
    cleanup.rules.push(rule.id)

    const [first] = await sql`
      insert into transactions (kind, amount_cents, occurred_on, recurring_rule_id)
      values ('expense', 100, '2099-01-05', ${rule.id}) returning id
    `
    cleanup.transactions.push(first.id)

    // 这是「补生成跑两遍也不会重复」的物理保证，不是应用层记得先查一下
    assert.equal(
      await rejects(sql`
        insert into transactions (kind, amount_cents, occurred_on, recurring_rule_id)
        values ('expense', 100, '2099-01-05', ${rule.id})
      `),
      '23505',
    )
  })

  test('手工记账（无规则）在同一日期不受影响', async () => {
    const rows = await sql`
      insert into transactions (kind, amount_cents, occurred_on)
      values ('expense', 100, '2099-01-06'), ('expense', 200, '2099-01-06')
      returning id
    `
    assert.equal(rows.length, 2, '部分唯一索引的 WHERE 把手工记账也限制住了')
    cleanup.transactions.push(...rows.map((r) => r.id))
  })
})

describe('分类唯一性', { skip }, () => {
  test('同层级重名被拒，归档后可以重用该名字', async () => {
    const stamp = Date.now()
    const name = `重名-${stamp}`

    const [first] = await sql`
      insert into categories (kind, name) values ('expense', ${name}) returning id
    `
    cleanup.categories.push(first.id)

    assert.equal(
      await rejects(sql`insert into categories (kind, name) values ('expense', ${name})`),
      '23505',
    )

    // 归档旧的那个，名字就释放了 —— 这正是一级分类用 partial unique index 的原因
    await sql`update categories set archived_at = now() where id = ${first.id}`
    const [second] = await sql`
      insert into categories (kind, name) values ('expense', ${name}) returning id
    `
    cleanup.categories.push(second.id)
    assert.ok(second.id)
  })
})

describe('预置分类的稳定身份', { skip }, () => {
  test('每个预置分类都有 seed_key，且唯一', async () => {
    const rows = await sql`
      select count(*)::int as total,
             count(seed_key)::int as with_key,
             count(distinct seed_key)::int as distinct_keys
      from categories where is_system
    `
    const { total, with_key, distinct_keys } = rows[0]
    assert.equal(total, with_key, '有预置分类缺 seed_key —— 改名后会被 seed 复活')
    assert.equal(total, distinct_keys, 'seed_key 有重复')
    assert.equal(total, 96)
  })

  test('账户同样有 seed_key', async () => {
    // 只统计 seed_key 前缀为 account. 的预置账户 —— 否则本文件自己插入的
    // 临时账户（无 seed_key）会被算进去，断言会随测试执行顺序而飘。
    const [row] = await sql`
      select count(seed_key)::int as with_key,
             count(distinct seed_key)::int as distinct_keys,
             count(*) filter (where seed_key like 'account.%')::int as seeded
      from accounts
    `
    assert.equal(row.seeded, 5, '预置账户数量不对')
    assert.equal(row.with_key, row.distinct_keys, 'seed_key 有重复')
  })
})
