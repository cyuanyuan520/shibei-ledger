/**
 * 数据层端到端测试：打真实 HTTP + 真实 Neon。
 *
 *   npm run dev                    （另一个终端）
 *   APP_ACCESS_KEY=<密钥> npm run test:e2e
 *
 * 为什么这层必须有集成测试：只有打真实数据库才会暴露的问题，恰恰是这一层
 * 最容易踩的几类 —— bigint 经由驱动返回的是字符串、CHECK 约束的实际行为、
 * 外键 restrict 在删除时的表现、以及「余额是不是真的由流水推出来的」。
 * 单测用假对象永远测不到这些。
 *
 * 测试会自己创建并清理数据，重复跑不会留下残余。
 */
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173'
const ACCESS_KEY = process.env.APP_ACCESS_KEY ?? ''
const skip = ACCESS_KEY === '' ? '未设置 APP_ACCESS_KEY，跳过数据层集成测试' : false

/** 本地日期（用户所在时区的那一天） */
function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const TODAY = todayKey()
const MONTH = TODAY.slice(0, 7)
const MARK = `e${Date.now().toString(36)}`

let cookie = ''
const created = { transactions: [], categories: [], accounts: [] }

async function api(path, init = {}) {
  const headers = new Headers(init.headers)
  if (init.body !== undefined) headers.set('content-type', 'application/json')
  if (cookie) headers.set('cookie', cookie)
  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  const text = await res.text()
  let body
  try {
    body = text ? JSON.parse(text) : undefined
  } catch {
    body = text
  }
  return { status: res.status, body }
}

const get = (p) => api(p)
const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b) })
const patch = (p, b) => api(p, { method: 'PATCH', body: JSON.stringify(b) })
const del = (p) => api(p, { method: 'DELETE' })

/** 账户余额，便于做「记账前后差额」这类断言 */
async function balances() {
  const { body } = await get('/api/accounts')
  const map = {}
  for (const a of body.accounts) map[a.name] = a.balanceCents
  return map
}

let accounts
let categories

before(async () => {
  if (skip) return
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: ACCESS_KEY }),
  })
  assert.equal(login.status, 200, '登录失败，请检查 APP_ACCESS_KEY')
  cookie = (login.headers.getSetCookie()[0] ?? '').split(';')[0]

  const acc = await get('/api/accounts')
  accounts = acc.body.accounts
  const cat = await get('/api/categories')
  categories = cat.body
})

after(async () => {
  if (skip) return
  // 先删流水再删分类（分类有引用时删不掉）；单个失败不阻断后续，
  // 否则一次意外就会在库里留下满地残骸，污染下一次断言。
  for (const id of [...created.transactions].reverse()) {
    try {
      await del(`/api/transactions/${id}`)
    } catch {
      /* 已经不在了 */
    }
  }
  for (const id of [...created.categories].reverse()) {
    try {
      await del(`/api/categories/${id}`)
    } catch {
      /* 已经不在了 */
    }
  }
  for (const id of [...created.accounts].reverse()) {
    try {
      await del(`/api/accounts/${id}`)
    } catch {
      /* 有引用或已不在 */
    }
  }
})

function findRoot(kind, name) {
  return categories.tree[kind].find((c) => c.name === name)
}

function findChild(kind, rootName, childName) {
  return findRoot(kind, rootName)?.children.find((c) => c.name === childName)
}

function accountId(name) {
  const found = accounts.find((a) => a.name === name)
  assert.ok(found, `找不到预置账户「${name}」`)
  return found.id
}

// ---------------------------------------------------------------------------

describe('预置数据', { skip }, () => {
  test('分类树是 11 个支出科目 + 5 个收入科目', () => {
    assert.equal(categories.tree.expense.length, 11)
    assert.equal(categories.tree.income.length, 5)
  })

  test('分类总数 96（16 个一级 + 80 个子目）', () => {
    const childCount =
      categories.tree.expense.reduce((s, c) => s + c.children.length, 0) +
      categories.tree.income.reduce((s, c) => s + c.children.length, 0)
    assert.equal(categories.all.length, 96)
    assert.equal(childCount, 80)
  })

  test('一级分类带图标，子目不带', () => {
    const 餐饮 = findRoot('expense', '餐饮')
    assert.equal(餐饮.icon, 'UtensilsCrossed')
    assert.equal(餐饮.children.length, 10)
    assert.deepEqual(餐饮.children.map((c) => c.name).slice(0, 3), ['早餐', '午餐', '晚餐'])
  })

  test('预置账户齐备且带有初始余额字段', () => {
    assert.equal(accounts.length, 5)
    for (const name of ['现金', '微信钱包', '支付宝', '储蓄卡', '信用卡']) {
      const a = accounts.find((x) => x.name === name)
      assert.ok(a, `缺少账户 ${name}`)
      assert.equal(typeof a.balanceCents, 'number', '余额必须是数字，不能是 bigint 的字符串')
      assert.equal(typeof a.initialBalanceCents, 'number')
    }
  })
})

describe('记账', { skip }, () => {
  test('支出写入后回读到完整 DTO（分类、父级、图标都在）', async () => {
    const 午餐 = findChild('expense', '餐饮', '午餐')
    const res = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 3250,
      occurredOn: TODAY,
      categoryId: 午餐.id,
      accountId: accountId('现金'),
      note: MARK,
    })

    assert.equal(res.status, 201, JSON.stringify(res.body))
    created.transactions.push(res.body.transaction.id)

    const t = res.body.transaction
    assert.equal(t.amountCents, 3250)
    assert.equal(t.categoryName, '午餐')
    assert.equal(t.parentCategoryName, '餐饮')
    // 子目没有自己的图标，应该落在父级上，于是「午餐」也会显示餐饮的图案
    assert.equal(t.categoryIcon, 'UtensilsCrossed')
    assert.equal(t.accountName, '现金')
  })

  test('余额由流水推导：支出后现金减少相同金额', async () => {
    const before = await balances()
    const 午餐 = findChild('expense', '餐饮', '午餐')

    const res = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 1000,
      occurredOn: TODAY,
      categoryId: 午餐.id,
      accountId: accountId('现金'),
      note: MARK,
    })
    created.transactions.push(res.body.transaction.id)

    const after = await balances()
    assert.equal(after['现金'], before['现金'] - 1000)
  })

  test('转账让两个账户同时变动，且不计入收支', async () => {
    const before = await balances()
    const beforeSummary = (await get(`/api/summary?month=${MONTH}`)).body

    const res = await post('/api/transactions', {
      kind: 'transfer',
      amountCents: 50000,
      occurredOn: TODAY,
      accountId: accountId('现金'),
      toAccountId: accountId('储蓄卡'),
      note: MARK,
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    created.transactions.push(res.body.transaction.id)

    const after = await balances()
    assert.equal(after['现金'], before['现金'] - 50000)
    assert.equal(after['储蓄卡'], before['储蓄卡'] + 50000)

    // 转账既不是收入也不是支出 —— 否则「搬家」会被算成一次赚钱
    const afterSummary = (await get(`/api/summary?month=${MONTH}`)).body
    assert.equal(afterSummary.totals.expenseCents, beforeSummary.totals.expenseCents)
    assert.equal(afterSummary.totals.incomeCents, beforeSummary.totals.incomeCents)
  })

  test('流水列表按日分组，并给出当日小计', async () => {
    const { status, body } = await get(`/api/transactions?month=${MONTH}`)
    assert.equal(status, 200)
    assert.equal(body.from, `${MONTH}-01`)

    const day = body.days.find((d) => d.date === TODAY)
    assert.ok(day, '今天的账目应该出现在分组里')
    assert.ok(day.items.some((i) => i.note === MARK))
    assert.equal(typeof day.expenseCents, 'number')
    assert.equal(typeof day.incomeCents, 'number')
  })

  test('汇总与列表给出的合计一致', async () => {
    const list = (await get(`/api/transactions?month=${MONTH}`)).body
    const summary = (await get(`/api/summary?month=${MONTH}`)).body
    assert.equal(summary.totals.expenseCents, list.totals.expenseCents)
    assert.equal(summary.totals.incomeCents, list.totals.incomeCents)
    // 总数要对 totalCount（区间全量），不是 totals.count（本次窗口）
    assert.equal(summary.totals.count, list.totalCount)
  })

  test('列表会告知是否被截断，而不是默默少给', async () => {
    const body = (await get(`/api/transactions?month=${MONTH}`)).body
    assert.equal(typeof body.hasMore, 'boolean')
    assert.equal(typeof body.totalCount, 'number')
    assert.equal(body.limit, 500)
    assert.ok(body.totalCount >= body.totals.count)
    // 没被截断时，每个日结都应该是完整的
    if (!body.hasMore) {
      assert.ok(body.days.every((d) => d.partial === false))
    }
  })
})

describe('契约约束', { skip }, () => {
  const base = () => ({
    kind: 'expense',
    amountCents: 100,
    occurredOn: TODAY,
    categoryId: findChild('expense', '餐饮', '午餐').id,
  })

  test('金额为 0 被拒', async () => {
    const res = await post('/api/transactions', { ...base(), amountCents: 0 })
    assert.equal(res.status, 400)
  })

  test('负金额被拒（方向由 kind 表达，金额恒为正）', async () => {
    const res = await post('/api/transactions', { ...base(), amountCents: -100 })
    assert.equal(res.status, 400)
  })

  test('金额超出可记录范围被拒', async () => {
    const res = await post('/api/transactions', { ...base(), amountCents: 1e11 })
    assert.equal(res.status, 400)
  })

  test('不存在的日期被拒（2 月 30 日）', async () => {
    const res = await post('/api/transactions', { ...base(), occurredOn: '2026-02-30' })
    assert.equal(res.status, 400)
  })

  test('转账的转出与转入不能是同一个账户', async () => {
    const id = accountId('现金')
    const res = await post('/api/transactions', {
      kind: 'transfer',
      amountCents: 100,
      occurredOn: TODAY,
      accountId: id,
      toAccountId: id,
    })
    assert.equal(res.status, 400)
  })

  test('转账不能带分类', async () => {
    const res = await post('/api/transactions', {
      kind: 'transfer',
      amountCents: 100,
      occurredOn: TODAY,
      accountId: accountId('现金'),
      toAccountId: accountId('储蓄卡'),
      categoryId: findChild('expense', '餐饮', '午餐').id,
    })
    assert.equal(res.status, 400)
  })

  test('支出不能带转入账户', async () => {
    const res = await post('/api/transactions', {
      ...base(),
      toAccountId: accountId('储蓄卡'),
    })
    assert.equal(res.status, 400)
  })

  test('非 UUID 的分类 ID 被拒', async () => {
    const res = await post('/api/transactions', { ...base(), categoryId: 'not-a-uuid' })
    assert.equal(res.status, 400)
  })
})

describe('修改与删除', { skip }, () => {
  test('修改金额后余额随之变化', async () => {
    const 午餐 = findChild('expense', '餐饮', '午餐')
    const created0 = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 2000,
      occurredOn: TODAY,
      categoryId: 午餐.id,
      accountId: accountId('现金'),
      note: MARK,
    })
    const id = created0.body.transaction.id
    created.transactions.push(id)

    const before = await balances()
    const res = await patch(`/api/transactions/${id}`, { amountCents: 3500 })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.transaction.amountCents, 3500)

    const after = await balances()
    assert.equal(after['现金'], before['现金'] - 1500)
  })

  test('删除账目后余额回到原值', async () => {
    const 午餐 = findChild('expense', '餐饮', '午餐')
    const before = await balances()

    const created0 = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 7777,
      occurredOn: TODAY,
      categoryId: 午餐.id,
      accountId: accountId('现金'),
      note: MARK,
    })
    const id = created0.body.transaction.id

    const mid = await balances()
    assert.equal(mid['现金'], before['现金'] - 7777)

    assert.equal((await del(`/api/transactions/${id}`)).status, 200)

    const after = await balances()
    assert.equal(after['现金'], before['现金'], '删除后余额必须完全复原')
  })

  test('删除不存在的账目返回 404', async () => {
    const res = await del('/api/transactions/00000000-0000-4000-8000-000000000000')
    assert.equal(res.status, 404)
  })

  test('回归：PATCH 账户不会动初始余额、图标与净资产标记', async () => {
    // 这条断言针对一个真实的静默数据损坏：Zod v4 的 .partial() 不会吞掉字段内部
    // 的 .default()，于是「只改个名字」会把初始余额清成 0、图标复位、把
    // 不计入净资产的账户翻回 true —— 响应还是 200，用户完全看不出来。
    const created0 = await post('/api/accounts', {
      name: `回归-${MARK}`,
      kind: 'cash',
      icon: 'Banknote',
      initialBalanceCents: 500000,
      includeInNetWorth: false,
    })
    assert.equal(created0.status, 201, JSON.stringify(created0.body))
    const id = created0.body.account.id
    created.accounts.push(id)

    const renamed = await patch(`/api/accounts/${id}`, { name: `回归改-${MARK}` })
    assert.equal(renamed.status, 200)

    const after = (await get('/api/accounts')).body.accounts.find((a) => a.id === id)
    assert.ok(after, '账户不见了')
    assert.equal(after.name, `回归改-${MARK}`)
    assert.equal(after.initialBalanceCents, 500000, '改个名把初始余额清零了')
    assert.equal(after.icon, 'Banknote', '图标被复位成默认值了')
    assert.equal(after.includeInNetWorth, false, '净资产标记被翻回 true 了')
  })

  test('回归：PATCH 流水不会清空备注', async () => {
    const 午餐 = findChild('expense', '餐饮', '午餐')
    const created0 = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 100,
      occurredOn: TODAY,
      categoryId: 午餐.id,
      note: `备注-${MARK}`,
    })
    const id = created0.body.transaction.id
    created.transactions.push(id)

    assert.equal((await patch(`/api/transactions/${id}`, { amountCents: 200 })).status, 200)

    const after = (await get(`/api/transactions?month=${MONTH}`)).body.days
      .flatMap((d) => d.items)
      .find((i) => i.id === id)
    assert.ok(after, '流水不见了')
    assert.equal(after.amountCents, 200)
    assert.equal(after.note, `备注-${MARK}`, '只改金额却把备注抹掉了')
  })

  test('自建分类有账目引用时不能删除，但可以归档', async () => {
    // 用自建分类而不是内置分类：「内置」会先被 isSystem 拦下（对用户来说那句提示
    // 更有用），所以「被引用」这条规则只有自建分类才测得到。
    const name = `临时-${MARK}`
    const created0 = await post('/api/categories', { name, kind: 'expense' })
    assert.equal(created0.status, 201, JSON.stringify(created0.body))
    const categoryId = created0.body.id
    created.categories.push(categoryId)

    const txn = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 100,
      occurredOn: TODAY,
      categoryId,
      note: MARK,
    })
    created.transactions.push(txn.body.transaction.id)

    const res = await del(`/api/categories/${categoryId}`)
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'category_in_use')

    // 报错必须同时给出路：归档应当可行
    const archived = await patch(`/api/categories/${categoryId}`, { archived: true })
    assert.equal(archived.status, 200)
  })

  test('同级重名被拒', async () => {
    const name = `重名-${MARK}`
    const first = await post('/api/categories', { name, kind: 'expense' })
    if (first.body?.id) created.categories.push(first.body.id)
    assert.equal(first.status, 201)

    const second = await post('/api/categories', { name, kind: 'expense' })
    if (second.body?.id) created.categories.push(second.body.id)
    assert.equal(second.status, 409)
    assert.equal(second.body.code, 'duplicate_category')
  })

  test('分类最多两级', async () => {
    const root = await post('/api/categories', { name: `甲-${MARK}`, kind: 'expense' })
    assert.equal(root.status, 201, JSON.stringify(root.body))
    created.categories.push(root.body.id)

    const child = await post('/api/categories', {
      name: `乙-${MARK}`,
      kind: 'expense',
      parentId: root.body.id,
    })
    assert.equal(child.status, 201, JSON.stringify(child.body))
    created.categories.push(child.body.id)

    const three = await post('/api/categories', {
      name: `丙-${MARK}`,
      kind: 'expense',
      parentId: child.body.id,
    })
    // 防御性登记：万一没被拒（说明约束失效了），也要把它清掉
    if (three.body?.id) created.categories.push(three.body.id)
    assert.equal(three.status, 400)
    assert.equal(three.body.code, 'too_deep')
  })

  test('子分类必须与上级同属支出或收入', async () => {
    const root = await post('/api/categories', { name: `收-${MARK}`, kind: 'income' })
    assert.equal(root.status, 201, JSON.stringify(root.body))
    created.categories.push(root.body.id)

    const res = await post('/api/categories', {
      name: `错-${MARK}`,
      kind: 'expense',
      parentId: root.body.id,
    })
    if (res.body?.id) created.categories.push(res.body.id)
    assert.equal(res.status, 400)
    assert.equal(res.body.code, 'kind_mismatch')
  })

  test('内置分类不能删除，只能归档', async () => {
    const 餐饮 = findRoot('expense', '餐饮')
    const res = await del(`/api/categories/${餐饮.id}`)
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'system_category')
  })

  test('有账目引用的账户不能删除，只能归档', async () => {
    const res = await del(`/api/accounts/${accountId('现金')}`)
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'account_in_use')
  })
})

describe('鉴权默认', { skip }, () => {
  test('所有数据接口在无会话时返回 401', async () => {
    const saved = cookie
    cookie = ''
    try {
      for (const path of [
        '/api/accounts',
        '/api/categories',
        '/api/transactions',
        '/api/summary',
      ]) {
        const res = await get(path)
        assert.equal(res.status, 401, `${path} 竟然允许匿名访问`)
      }
    } finally {
      cookie = saved
    }
  })
})
