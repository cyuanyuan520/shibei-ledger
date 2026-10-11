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
    const categoryId = created0.body.category.id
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
    if (first.body?.category?.id) created.categories.push(first.body.category.id)
    assert.equal(first.status, 201)

    const second = await post('/api/categories', { name, kind: 'expense' })
    if (second.body?.category?.id) created.categories.push(second.body.category.id)
    assert.equal(second.status, 409)
    assert.equal(second.body.code, 'duplicate_category')
  })

  test('分类最多两级', async () => {
    const root = await post('/api/categories', { name: `甲-${MARK}`, kind: 'expense' })
    assert.equal(root.status, 201, JSON.stringify(root.body))
    created.categories.push(root.body.category.id)

    const child = await post('/api/categories', {
      name: `乙-${MARK}`,
      kind: 'expense',
      parentId: root.body.category.id,
    })
    assert.equal(child.status, 201, JSON.stringify(child.body))
    created.categories.push(child.body.category.id)

    const three = await post('/api/categories', {
      name: `丙-${MARK}`,
      kind: 'expense',
      parentId: child.body.category.id,
    })
    // 防御性登记：万一没被拒（说明约束失效了），也要把它清掉
    if (three.body?.category?.id) created.categories.push(three.body.category.id)
    assert.equal(three.status, 400)
    assert.equal(three.body.code, 'too_deep')
  })

  test('子分类必须与上级同属支出或收入', async () => {
    const root = await post('/api/categories', { name: `收-${MARK}`, kind: 'income' })
    assert.equal(root.status, 201, JSON.stringify(root.body))
    created.categories.push(root.body.category.id)

    const res = await post('/api/categories', {
      name: `错-${MARK}`,
      kind: 'expense',
      parentId: root.body.category.id,
    })
    if (res.body?.category?.id) created.categories.push(res.body.category.id)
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

// ---------------------------------------------------------------------------
// Gate 2 复审指出的三个证据缺口。
//
// 它们有一个共同点：都是「已经实现、手工验过、但没有任何断言」的行为。
// 手工验证过的东西最危险 —— 它在下次重构时没有任何东西拦着它坏掉，
// 而所有人都会以为它已经被覆盖了。

/**
 * 用一个远离现实的月份做隔离。
 *
 * 不能用 TODAY 所在的那个月：同一文件里别的用例会往那里写数据，
 * 于是「本月有几笔」这个前提会随着用例顺序变化 —— 那类测试会偶尔变红，
 * 而偶尔变红的测试最后总是被忽略。
 * 选 2097 是因为约束测试用的是 2099，两个文件共享同一个数据库。
 */
const ISOLATED_MONTH = '2097-03'
const ISOLATED_DAY = '2097-03-15'

// ---------------------------------------------------------------------------
// 写操作的响应形状。
//
// 这条不变量曾经是破的，而且破了很久没人发现：
//   POST  /api/transactions → { transaction: {...完整 DTO} }
//   POST  /api/categories   → { id: "..." }          ← 不一致
//   PATCH /api/categories   → { ok: true }           ← 不一致
//   PATCH /api/accounts     → { ok: true }           ← 不一致
//
// 而前端把它们的返回类型都声明成了 { category: CategoryDto } / { account: AccountDto }。
//
// 这类错误**编译器拦不住**：响应体的类型是运行时才有的，
// 客户端那句泛型参数只是一句断言。唯一能拦住它的，
// 是一个真的去看响应体的测试。
//
// 要求「返回资源」而不是「返回 { ok: true }」的理由是具体的：
// 客户端据此可以直接更新本地状态，而不必为了确认一次改名是否正确
// 再拉一遍全量列表（那在冷启动的 Neon 上是好几秒）。
// ---------------------------------------------------------------------------

describe('写操作都返回受影响的资源', { skip }, () => {
  test('新建与修改的响应体带有命名后的完整资源', async () => {
    const account = await post('/api/accounts', { name: `${MARK}形状`, kind: 'cash' })
    assert.equal(account.status, 201)
    created.accounts.push(account.body.account?.id)
    assert.ok(
      account.body.account?.id && typeof account.body.account.balanceCents === 'number',
      `POST /api/accounts 应返回 { account: AccountDto }，实际 ${JSON.stringify(account.body)}`,
    )

    const accountPatch = await patch(`/api/accounts/${account.body.account.id}`, {
      name: `${MARK}形状2`,
    })
    assert.equal(accountPatch.status, 200)
    assert.equal(
      accountPatch.body.account?.name,
      `${MARK}形状2`,
      `PATCH /api/accounts/:id 应返回 { account: AccountDto }，实际 ${JSON.stringify(accountPatch.body)}`,
    )

    const root = findRoot('expense', '餐饮')
    assert.ok(root)

    const category = await post('/api/categories', {
      name: `${MARK}形状`,
      kind: 'expense',
      parentId: root.id,
    })
    assert.equal(category.status, 201)
    created.categories.push(category.body.category?.id)
    assert.ok(
      category.body.category?.id && category.body.category.parentId === root.id,
      `POST /api/categories 应返回 { category: CategoryDto }，实际 ${JSON.stringify(category.body)}`,
    )

    const categoryPatch = await patch(`/api/categories/${category.body.category.id}`, {
      name: `${MARK}形状2`,
    })
    assert.equal(categoryPatch.status, 200)
    assert.equal(
      categoryPatch.body.category?.name,
      `${MARK}形状2`,
      `PATCH /api/categories/:id 应返回 { category: CategoryDto }，实际 ${JSON.stringify(categoryPatch.body)}`,
    )

    const transaction = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 100,
      occurredOn: ISOLATED_DAY,
      categoryId: root.id,
      accountId: accountId('现金'),
    })
    assert.equal(transaction.status, 201)
    created.transactions.push(transaction.body.transaction?.id)
    assert.ok(
      transaction.body.transaction?.id &&
        typeof transaction.body.transaction.amountCents === 'number',
      `POST /api/transactions 应返回 { transaction: TransactionDto }，实际 ${JSON.stringify(transaction.body)}`,
    )

    const transactionPatch = await patch(
      `/api/transactions/${transaction.body.transaction.id}`,
      { amountCents: 200 },
    )
    assert.equal(transactionPatch.status, 200)
    assert.equal(
      transactionPatch.body.transaction?.amountCents,
      200,
      `PATCH /api/transactions/:id 应返回 { transaction: TransactionDto }，实际 ${JSON.stringify(transactionPatch.body)}`,
    )

    // 删除只回一个确认 —— 资源已经不在了，没有东西可回
    const removed = await del(`/api/transactions/${transaction.body.transaction.id}`)
    assert.equal(removed.status, 200)
    assert.deepEqual(removed.body, { ok: true })
    created.transactions.pop()
  })
})

describe('分页截断', { skip }, () => {
  const made = []

  test('超出 limit 时必须给出 hasMore / totalCount，并标出被截断的那一天', async () => {
    const before = await get(`/api/transactions?month=${ISOLATED_MONTH}`)
    assert.equal(before.body.totalCount, 0, '这个隔离月份应当是空的，请检查是否有残留数据')

    const root = findRoot('expense', '餐饮')
    assert.ok(root, '找不到预置一级分类「餐饮」')

    for (let i = 0; i < 3; i += 1) {
      const res = await post('/api/transactions', {
        kind: 'expense',
        amountCents: 100 + i,
        occurredOn: ISOLATED_DAY,
        categoryId: root.id,
        accountId: accountId('现金'),
        note: `${MARK}-分页-${i}`,
      })
      assert.equal(res.status, 201)
      made.push(res.body.transaction.id)
    }

    const full = await get(`/api/transactions?month=${ISOLATED_MONTH}`)
    assert.equal(full.body.totalCount, 3)
    assert.equal(full.body.hasMore, false)

    const cut = await get(`/api/transactions?month=${ISOLATED_MONTH}&limit=2`)
    assert.equal(cut.body.limit, 2)
    assert.equal(cut.body.totalCount, 3, 'totalCount 必须是区间全量，不受 limit 影响')
    assert.equal(cut.body.hasMore, true, '被截断了却不说 —— 用户会以为这个月只有 2 笔')
    assert.equal(cut.body.days.flatMap((d) => d.items).length, 2)
    assert.ok(
      cut.body.days.some((d) => d.partial),
      '被截断的那一天必须标 partial：它的日计不是全天合计，画成结算双横线等于让纸说谎',
    )

    // 不截断时不该有 partial —— 否则这个信号没有信息量
    assert.ok(full.body.days.every((d) => d.partial === false))
  })

  after(async () => {
    for (const id of made) {
      try {
        await del(`/api/transactions/${id}`)
      } catch {
        /* 已经不在了 */
      }
    }
  })
})

describe('分类筛选包含子目', { skip }, () => {
  const made = { transactions: [], categories: [] }

  test('按一级分类筛选时，挂在子目上的账也要出现', async () => {
    const root = findRoot('expense', '餐饮')
    const created_ = await post('/api/categories', {
      name: `${MARK}咖啡`,
      kind: 'expense',
      parentId: root.id,
    })
    // 先把 id 记进清理列表再断言。
    // 反过来的话，只要断言挂了，这条刚建出来的数据就永远没人清 ——
    // 而残留的分类会让下一次跑「分类总数 96」那条用例莫名其妙地变红，
    // 排查半天才会发现根因在上一次失败的运行里。
    assert.equal(created_.status, 201)
    const child = created_.body.category
    assert.ok(
      child?.id,
      `POST /api/categories 必须返回 { category: {...} }，实际拿到 ${JSON.stringify(created_.body)}`,
    )
    made.categories.push(child.id)

    const txn = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 2900,
      occurredOn: ISOLATED_DAY,
      categoryId: child.id,
      accountId: accountId('现金'),
      note: `${MARK}-子目筛选`,
    })
    assert.equal(txn.status, 201)
    assert.ok(txn.body.transaction?.id)
    made.transactions.push(txn.body.transaction.id)

    const byRoot = await get(
      `/api/transactions?month=${ISOLATED_MONTH}&categoryId=${root.id}`,
    )
    assert.equal(
      byRoot.body.totalCount,
      1,
      '点「餐饮」看不到挂在「午餐」上的账 —— 用户会直接理解成数据丢了',
    )

    const byChild = await get(
      `/api/transactions?month=${ISOLATED_MONTH}&categoryId=${child.id}`,
    )
    assert.equal(byChild.body.totalCount, 1)

    // 另一个一级分类不该被带进来
    const other = findRoot('expense', '交通')
    const byOther = await get(
      `/api/transactions?month=${ISOLATED_MONTH}&categoryId=${other.id}`,
    )
    assert.equal(byOther.body.totalCount, 0)
  })

  after(async () => {
    for (const id of made.transactions) {
      try {
        await del(`/api/transactions/${id}`)
      } catch {
        /* 已经不在了 */
      }
    }
    for (const id of made.categories) {
      try {
        await del(`/api/categories/${id}`)
      } catch {
        /* 已经被引用 */
      }
    }
  })
})

// ---------------------------------------------------------------------------
// 预置数据的幂等性。
//
// 这条曾经只是「手工验过」：改名之后重跑 seed 会不会把它复活成两条？
// 归档之后重跑会不会又冒出来？
//
// 手工验证在这里特别不可靠 —— 第一次跑 seed 会引入 seed_key，
// 而第二次跑之后数据已经变了，靠肉眼比对 96 行根本看不出多了哪一行。
// 所以这个用例真的去跑一次 `npm run db:seed`，然后断言。
// ---------------------------------------------------------------------------

describe('预置数据重跑不复活已改动的项', { skip }, () => {
  test('改名 + 归档的子目不被 seed 复活；一级分类的图标仍然被同步', async () => {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const path = await import('node:path')
    const run = promisify(execFile)
    const root = path.resolve(import.meta.dirname, '..')

    const all = (await get('/api/categories')).body.all
    const systemChild = all.find(
      (c) => c.isSystem && c.parentId !== null && c.name === '早餐',
    )
    assert.ok(systemChild, '找不到预置子目「早餐」')

    const rootCategory = all.find((c) => c.isSystem && c.parentId === null && c.name === '餐饮')
    assert.ok(rootCategory, '找不到预置一级分类「餐饮」')

    const totalBefore = all.length
    const customName = `${MARK}早饭`
    const originalIcon = rootCategory.icon

    // 改掉用户可见的两样东西：子目的名字、一级分类的图标
    assert.equal((await patch(`/api/categories/${systemChild.id}`, { name: customName })).status, 200)
    assert.equal(
      (await patch(`/api/categories/${systemChild.id}`, { archived: true })).status,
      200,
    )
    assert.equal(
      (await patch(`/api/categories/${rootCategory.id}`, { icon: 'PiggyBank' })).status,
      200,
    )

    try {
      // 真跑一次 seed。
      //
      // 用异步版本而不是 execFileSync：同步版会把**测试进程的整个事件循环**
      // 整整堵住十几秒。期间 HTTP 的 keep-alive 套接字会被服务端回收，
      // 而下一个复用它的 fetch 就会拿到 ECONNRESET —— 一个看起来像网络故障、
      // 实际上是测试自己造成的失败。
      await run('node', ['db/seed.ts'], { cwd: root })

      const after = (await get('/api/categories')).body.all

      // 列表接口只返回未归档的分类，所以我归档的那一条会从 103 变成 102。
      // 真正要断言的不是总数，而是「它没有被当成缺失而重建」：
      // 一旦 seed 退回按名字匹配，这里会多出一条叫「早餐」的新分类，
      // 而总数反而会变回 103 —— 那样看起来「数字对了」，实际多了一行幽灵数据。
      const resurrection = after.find((c) => c.name === '早餐')
      assert.equal(
        resurrection,
        undefined,
        'seed 把用户改过名的分类当成缺失，重新创建了一条同名的 —— 这就是「改一个名字换来一行幽灵数据」',
      )
      assert.equal(
        after.length,
        totalBefore - 1,
        `归档的那一条应当从列表里消失（${totalBefore} → ${after.length}，期望 ${totalBefore - 1}）`,
      )

      // 列表接口只返回**未归档**的分类，所以刚归档的那一条此刻不在 after 里。
      // 于是这里先取消归档再查一次 —— 顺序不能反：
      // 「总数少了一」正是「seed 没有把它重新插一遍」的证据，
      // 而先取消归档就正好把这条证据抹掉了。
      assert.equal(
        (await patch(`/api/categories/${systemChild.id}`, { archived: false })).status,
        200,
      )

      const revived = (await get('/api/categories')).body.all
      const stillThere = revived.find((c) => c.id === systemChild.id)
      assert.ok(stillThere, '原分类不见了：seed 没有按 seed_key 匹配，而是按名字重新插了一条')
      assert.equal(stillThere.name, customName, 'seed 把用户改的名字覆盖回去了')

      // 取消归档之后应当只多出这一条，而不是「这一条 + 一条新的『早餐』」。
      // filtered 的那个断言看起来多余，但它说的是另一件事：
      // 总数对上有很多种可能，「没有第二条同名的」只有一种。
      assert.equal(revived.length, totalBefore)
      assert.equal(
        revived.filter((c) => c.name === '早餐').length,
        0,
        '取消归档之后出现了第二条「早餐」—— 那就是一行名字对得上、内容重复的鬼数据',
      )

      const rootAfter = revived.find((c) => c.id === rootCategory.id)
      assert.equal(
        rootAfter.icon,
        originalIcon,
        '一级分类的图标应当被 seed 同步回预置值 —— 那是 seed 的职责，与「不碰名字」并不矛盾',
      )
    } finally {
      // 无论断言成败都要还原，否则后面的用例会缺一个「早餐」
      await patch(`/api/categories/${systemChild.id}`, { archived: false, name: '早餐' })
      await patch(`/api/categories/${rootCategory.id}`, { icon: originalIcon })
    }
  })
})
