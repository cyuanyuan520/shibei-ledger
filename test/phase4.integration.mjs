/**
 * Phase 4 端到端测试：统计 / 预算 / 周期记账 / 导出。
 *
 *   npm run dev                    （另一个终端）
 *   APP_ACCESS_KEY=<密钥> npm run test:e2e
 *
 * ── 这一层为什么不能只靠单测 ──
 *
 * `occurrences()` 的日期推算有 25 项单测盯着，但那些测试碰不到：
 *   · 水位线到底有没有真的写进数据库（batch 里少一条 update 也照样「成功」）
 *   · 唯一索引是不是真的挡住了第二次补生成（并发安全的真正保证在数据库）
 *   · 金额经过 neon-http 驱动往返之后还是不是整数（bigint 回来的是字符串）
 *   · CHECK 约束在 endsOn 到期时会不会让停用失败
 *
 * 这几件事全都只在真实数据库上才存在。
 *
 * 测试自己创建并清理数据，重复跑不留残余。
 */
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173'
const ACCESS_KEY = process.env.APP_ACCESS_KEY ?? ''
const skip = ACCESS_KEY === '' ? '未设置 APP_ACCESS_KEY，跳过 Phase 4 集成测试' : false

const MARK = `p4${Date.now().toString(36)}`

let cookie = ''
const created = { rules: [], budgets: [], categories: [], transactions: [] }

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
  return { status: res.status, body, headers: res.headers }
}

const get = (p) => api(p)
const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b) })
const patch = (p, b) => api(p, { method: 'PATCH', body: JSON.stringify(b) })
const del = (p) => api(p, { method: 'DELETE' })

// ---------------------------------------------------------------------------
// 日期助手（纯字符串，与服务端同一套约定）
// ---------------------------------------------------------------------------

function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number)
  const total = y * 12 + (m - 1) + delta
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

const money = (cents) => (cents / 100).toFixed(2)

let serverMonth
let accounts = []
/** 预算用例与 Gate 4 回归都要用的分类 id */
let foodParentId

before(async () => {
  if (skip) return

  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: ACCESS_KEY }),
  })
  assert.equal(login.status, 200, '登录失败，请检查 APP_ACCESS_KEY')
  cookie = (login.headers.getSetCookie()[0] ?? '').split(';')[0]

  // 用服务端自己认为的「当前月份」，而不是测试进程的本地时间 ——
  // 两者可能因为时区配置差一天，而所有周期规则都基于服务端的今天。
  const summary = await get('/api/summary')
  assert.equal(summary.status, 200)
  serverMonth = summary.body.month

  const acc = await get('/api/accounts')
  accounts = acc.body.accounts
})

after(async () => {
  if (skip) return
  for (const id of created.rules) await del(`/api/recurring/${id}`)
  for (const id of created.budgets) await del(`/api/budgets/${id}`)
  for (const id of created.transactions) await del(`/api/transactions/${id}`)
  // 分类有流水引用时删不掉（on delete restrict），这在清理顺序上是对的：
  // 流水先删，分类后删
  for (const id of created.categories) await del(`/api/categories/${id}`)
})

// ---------------------------------------------------------------------------
// 周期记账补生成
// ---------------------------------------------------------------------------

describe('周期记账 —— 补生成', () => {
  const m3 = () => shiftMonth(serverMonth, -3)
  const m2 = () => shiftMonth(serverMonth, -2)

  test('从锚点月份推算，每月 31 号不会漂成 28 号', async () => {
    if (skip) return

    // 规则：每月的 31 号，从三个月前的 1 号开始，到两个月前的月底结束。
    // 这个窗口完全落在过去，所以应当生成的日期是确定的：
    //   m3 月的 min(31, 该月天数)
    //   m2 月的 min(31, 该月天数)
    const res = await post('/api/recurring', {
      kind: 'expense',
      amountCents: 1234,
      note: MARK,
      frequency: 'monthly',
      dayOfMonth: 31,
      startsOn: `${m3()}-01`,
      endsOn: `${m2()}-${daysInMonth(m2())}`,
    })

    assert.equal(res.status, 201, JSON.stringify(res.body))
    created.rules.push(res.body.rule.id)

    const run = await post('/api/recurring/run', {})
    assert.equal(run.status, 200)
    assert.ok(run.body.rules >= 1, '至少处理了刚建的那条规则')

    const list = await get(`/api/transactions?from=${m3()}-01&to=${m2()}-${daysInMonth(m2())}&limit=1000`)
    const mine = list.body.days.flatMap((d) => d.items).filter((t) => t.note === MARK)

    const expected = [`${m3()}-${String(daysInMonth(m3())).padStart(2, '0')}`, `${m2()}-${String(daysInMonth(m2())).padStart(2, '0')}`]

    assert.deepEqual(
      mine.map((t) => t.occurredOn).sort(),
      expected.sort(),
      // 这条断言失败时直接打印出实际日期，比「长度不等」有用得多：
      // 漂移 bug 的症状正是「数量对、日期错」
    )

    for (const txn of mine) {
      assert.equal(txn.amountCents, 1234, '金额往返后仍是整数分')
      assert.equal(txn.recurringRuleId, res.body.rule.id, '来源规则标记必须写上')
      created.transactions.push(txn.id)
    }
  })

  test('重复执行不产生重复账目（幂等靠数据库唯一索引）', async () => {
    if (skip) return
    const wide = `from=${m3()}-01&to=${m2()}-${daysInMonth(m2())}&limit=1000`

    const before = await get(`/api/transactions?${wide}`)
    const countBefore = before.body.days.flatMap((d) => d.items).filter((t) => t.note === MARK).length
    assert.equal(countBefore, 2, '前置条件：第一轮已经补出了两笔')

    await post('/api/recurring/run', {})
    await post('/api/recurring/run', {})

    const after = await get(`/api/transactions?${wide}`)
    const countAfter = after.body.days.flatMap((d) => d.items).filter((t) => t.note === MARK).length

    assert.equal(countAfter, countBefore, `补生成又跑了两次，流水条数不该变（${countBefore} → ${countAfter}）`)
  })

  test('endsOn 已过：规则被自动停用，水位线停在 endsOn', async () => {
    if (skip) return
    const list = await get('/api/recurring')
    const rule = list.body.rules.find((r) => r.note === MARK)
    assert.ok(rule, '刚建的规则在列表里')

    assert.equal(rule.isActive, false, '结束日期已过，应当自动停用')
    assert.equal(rule.lastGeneratedOn, `${m2()}-${daysInMonth(m2())}`, '水位线停在 endsOn，不是今天')
    assert.equal(rule.nextOccurrence, null, '已停用就没有下一次')
    assert.ok(rule.generatedCount >= 2, `已生成的账目数应 >= 2，实际 ${rule.generatedCount}`)
  })

  test('单独改频率而不给「几号」会被拒（否则补生成会静默地替用户选一天）', async () => {
    if (skip) return

    const res = await post('/api/recurring', {
      kind: 'expense',
      amountCents: 500,
      note: MARK,
      frequency: 'monthly',
      startsOn: `${serverMonth}-01`,
    })

    assert.equal(res.status, 400, '每月重复缺 dayOfMonth 必须被拒')
    assert.match(JSON.stringify(res.body), /几号/)
  })

  test('把已停用的规则改回启用，且不会重复补生成', async () => {
    if (skip) return
    const list = await get('/api/recurring')
    const rule = list.body.rules.find((r) => r.note === MARK)

    const res = await patch(`/api/recurring/${rule.id}`, { isActive: true })
    assert.equal(res.status, 200)
    // endsOn 已过 → nextOccurrence 仍然是 null（不因为被手动启用就复活）
    assert.equal(res.body.rule.nextOccurrence, null)

    const run = await post('/api/recurring/run', {})
    assert.equal(run.status, 200)

    // ★ 必须显式给区间。
    //  1. `GET /api/transactions` 不给 from/to 时默认只返回**当月**，
    //     而这条规则的账目在三个月前 —— 忘了区间就会拿到 0 条，
    //     并且断言「条数不变」也会因为两边都是 0 而假绿。
    //  2. 区间要盖住 m3 到 m2。
    const txns = await get(`/api/transactions?from=${m3()}-01&to=${m2()}-${daysInMonth(m2())}&limit=1000`)
    const mine = txns.body.days.flatMap((d) => d.items).filter((t) => t.note === MARK)
    assert.equal(mine.length, 2, `启用不会把已经生成过的日期再补一遍（实际拿到 ${mine.length} 条）`)
  })
})

// ---------------------------------------------------------------------------
// 预算
// ---------------------------------------------------------------------------

describe('预算', () => {
  let childId

  test('准备一个一级分类与一个子分类', async () => {
    if (skip) return

    const parent = await post('/api/categories', {
      name: `${MARK}餐饮`,
      kind: 'expense',
      icon: 'Utensils',
    })
    assert.equal(parent.status, 201)
    foodParentId = parent.body.category.id
    created.categories.push(foodParentId)

    const child = await post('/api/categories', {
      name: `${MARK}午餐`,
      kind: 'expense',
      parentId: foodParentId,
    })
    assert.equal(child.status, 201)
    childId = child.body.category.id
    created.categories.push(childId)

    // 一笔记在一级分类下，一笔记在子分类下
    for (const [categoryId, amount] of [
      [foodParentId, 1000],
      [childId, 2500],
    ]) {
      const txn = await post('/api/transactions', {
        kind: 'expense',
        amountCents: amount,
        occurredOn: `${serverMonth}-05`,
        categoryId,
        note: MARK,
      })
      assert.equal(txn.status, 201)
      created.transactions.push(txn.body.transaction.id)
    }
  })

  test('分类预算的「已花」把子分类算进去', async () => {
    if (skip) return

    const res = await post('/api/budgets', {
      month: serverMonth,
      categoryId: foodParentId,
      amountCents: 5000,
    })

    assert.equal(res.status, 200, JSON.stringify(res.body))
    created.budgets.push(res.body.budget.id)

    assert.equal(res.body.budget.categoryId, foodParentId)
    // 1000（记在一级）+ 2500（记在子级）
    assert.equal(res.body.budget.spentCents, 3500, '子分类的支出必须计入一级分类的预算')
    assert.equal(res.body.budget.remainingCents, 1500)
  })

  test('同一个 (月份, 分类) 再设一次是改而不是新增', async () => {
    if (skip) return

    const res = await post('/api/budgets', {
      month: serverMonth,
      categoryId: foodParentId,
      amountCents: 8000,
    })

    assert.equal(res.status, 200)
    assert.equal(res.body.budget.id, created.budgets[0], 'id 不变，说明是更新而不是插了一条新的')
    assert.equal(res.body.budget.amountCents, 8000)
    assert.equal(res.body.budget.remainingCents, 4500)

    const list = await get(`/api/budgets?month=${serverMonth}`)
    assert.equal(list.body.categories.filter((b) => b.categoryId === foodParentId).length, 1, '列表里只能有一条')
  })

  test('总预算的「已花」包含未分类的支出', async () => {
    if (skip) return

    // 一笔没有分类的支出
    const txn = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 700,
      occurredOn: `${serverMonth}-06`,
      note: MARK,
    })
    assert.equal(txn.status, 201)
    created.transactions.push(txn.body.transaction.id)

    const res = await post('/api/budgets', { month: serverMonth, amountCents: 100000 })
    assert.equal(res.status, 200)
    created.budgets.push(res.body.budget.id)

    const total = res.body.budget.spentCents
    const budgets = (await get(`/api/budgets?month=${serverMonth}`)).body
    const categoryBudget = budgets.categories.find((b) => b.categoryId === foodParentId)

    // ★ 不去断言「差额恰好是 700」。
    //
    //   那个断言假设当月只有本用例造的这一笔未分类支出 —— 而它是**假的**：
    //   真实使用下本来就会有别的未分类流水（截图用的种子数据里就有），
    //   于是这条测试会因为「数据库里还有别的数据」而变红，
    //   而它想钉住的东西其实完全正常。
    //   （这个坑真的踩过一次，我差点去查服务端的聚合 SQL。）
    //
    //   要钉的是**不变量**：总预算的已花 − 分类预算的已花 == 未分类支出合计。
    //   期望值从统计接口取，而不是从「我以为数据库里有什么」取。
    const stats = await get(`/api/stats?month=${serverMonth}`)
    const uncategorized = stats.body.expenseByCategory.find((item) => item.categoryId === null)
    const expectedUncategorized = uncategorized?.amountCents ?? 0

    assert.ok(expectedUncategorized >= 700, '本用例刚造的那 700 分应当计入未分类')

    // 分类预算只加总「有一级分类」的那些，所以差额正好是未分类支出
    const categorizedTotal = (await get(`/api/stats?month=${serverMonth}`)).body.expenseByCategory
      .filter((item) => item.categoryId !== null)
      .reduce((acc, item) => acc + item.amountCents, 0)

    assert.equal(
      total,
      categorizedTotal + expectedUncategorized,
      '总预算的已花 = 有分类的支出 + 未分类的支出',
    )
    assert.equal(
      total - categoryBudget.spentCents,
      expectedUncategorized,
      '总预算比分类预算多出的部分正是未分类支出',
    )
    // 分类预算只覆盖它自己那一级（含子级），所以它一定小于总额
    assert.ok(categoryBudget.spentCents < total, '分类预算不该把未分类的钱也算进去')
  })

  test('给收入分类设预算会被拒', async () => {
    if (skip) return

    const income = await post('/api/categories', { name: `${MARK}工资`, kind: 'income', icon: 'Wallet' })
    assert.equal(income.status, 201)
    created.categories.push(income.body.category.id)

    const res = await post('/api/budgets', {
      month: serverMonth,
      categoryId: income.body.category.id,
      amountCents: 1000,
    })

    assert.equal(res.status, 400)
    assert.equal(res.body.code, 'kind_mismatch')
  })

  test('超支只是负数，不另设字段', async () => {
    if (skip) return

    const res = await post('/api/budgets', {
      month: serverMonth,
      categoryId: foodParentId,
      amountCents: 3000, // 已花 3500
    })

    assert.equal(res.body.budget.remainingCents, -500)
    assert.equal(res.body.budget.spentCents, 3500)
  })
})

// ---------------------------------------------------------------------------
// 统计
// ---------------------------------------------------------------------------

describe('统计', () => {
  test('分类占比按一级分类聚合，子分类不另算一项', async () => {
    if (skip) return

    const res = await get(`/api/stats?month=${serverMonth}`)
    assert.equal(res.status, 200, JSON.stringify(res.body))

    const shares = res.body.expenseByCategory
    const mine = shares.filter((s) => s.categoryId?.length > 0)

    // 「餐饮」只出现一次，且金额是 1000 + 2500
    const parent = shares.find((s) => s.categoryId && s.name.startsWith(MARK) && !s.name.endsWith('午餐'))
    assert.ok(parent, `一级分类应当出现在占比里：${JSON.stringify(shares.map((s) => s.name))}`)
    assert.equal(parent.amountCents, 3500)

    // 子分类**不得**单独出现
    const child = shares.find((s) => s.name.endsWith('午餐'))
    assert.equal(child, undefined, '子分类不能单独成为一项 —— 那会与它的一级分类重复计数')

    // 占比之和不得明显超过 1
    const sum = mine.reduce((acc, s) => acc + s.amountCents, 0)
    const shareSum = mine.reduce((acc, s) => acc + s.share, 0)
    assert.ok(shareSum <= 1.0001, `占比之和 ${shareSum} 不应超过 1`)
    assert.ok(sum <= res.body.totals.expenseCents, '各分类金额之和不应超过支出合计')
  })

  test('未分类支出归入「未分类」，不会从统计里消失', async () => {
    if (skip) return

    const res = await get(`/api/stats?month=${serverMonth}`)
    const uncategorized = res.body.expenseByCategory.find((s) => s.categoryId === null)
    assert.ok(uncategorized, '未分类的支出必须有一项')
    assert.equal(uncategorized.name, '未分类')
    assert.ok(uncategorized.amountCents >= 700)
  })

  test('每天都有数据点（含没有账目的那几天）', async () => {
    if (skip) return

    const res = await get(`/api/stats?month=${serverMonth}`)
    const days = res.body.daily
    assert.equal(days.length, daysInMonth(serverMonth), '当月每一天都要有一个点')

    const sums = days.reduce((acc, d) => acc + d.expenseCents, 0)
    assert.equal(sums, res.body.totals.expenseCents, '每日之和必须等于月合计')
  })

  test('月度趋势的月份连续且以当月结尾', async () => {
    if (skip) return

    const res = await get(`/api/stats?month=${serverMonth}&months=6`)
    const trend = res.body.monthlyTrend

    assert.equal(trend.length, 6)
    assert.equal(trend.at(-1).month, serverMonth)
    for (let i = 1; i < trend.length; i += 1) {
      assert.equal(trend[i].month, shiftMonth(trend[i - 1].month, 1), '月份必须连续，不能跳过没有账目的月')
    }
    assert.equal(trend.at(-1).expenseCents, res.body.totals.expenseCents, '最后一个点就是当月合计')
  })

  test('环比的上个月用同口径（不是「上个月的上个月」）', async () => {
    if (skip) return

    const res = await get(`/api/stats?month=${serverMonth}&months=3`)
    const previousMonth = shiftMonth(serverMonth, -1)
    const fromTrend = res.body.monthlyTrend.find((p) => p.month === previousMonth)

    if (res.body.previous === null) {
      assert.equal(fromTrend.expenseCents, 0, 'previous 为 null 时应趋势里上月确实是 0')
    } else {
      assert.equal(res.body.previous.month, previousMonth)
      assert.equal(res.body.previous.expenseCents, fromTrend.expenseCents, '两处的上月合计必须是同一个数')
    }
  })
})

// ---------------------------------------------------------------------------
// 导出
// ---------------------------------------------------------------------------

describe('导出', () => {
  test('CSV 带 UTF-8 BOM，否则 Excel 会把中文读成乱码', async () => {
    if (skip) return

    const res = await fetch(`${BASE}/api/export?format=csv`, { headers: { cookie } })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/)

    const bytes = new Uint8Array(await res.arrayBuffer())
    // EF BB BF
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], '缺少 BOM')

    const text = new TextDecoder().decode(bytes)
    assert.match(text, /日期,类型,金额\(元\)/, '表头')
    assert.ok(text.includes(MARK), '本次测试造的数据应当出现在导出里')
    // 行尾必须是 CRLF
    assert.ok(text.includes('\r\n'))
  })

  test('CSV 的行数等于流水条数（换行不能被备注里的换行撑破）', async () => {
    if (skip) return

    const withNewline = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 100,
      occurredOn: `${serverMonth}-07`,
      note: `${MARK}第一行\n第二行`,
    })
    assert.equal(withNewline.status, 201)
    created.transactions.push(withNewline.body.transaction.id)

    const csv = await fetch(`${BASE}/api/export?format=csv`, { headers: { cookie } })
    const text = await csv.text()
    const dataLines = text.trimEnd().split('\r\n').length - 1 // 减去表头

    // ★ 拿 JSON 导出来对比，而不是拿 /api/transactions 的 totalCount。
    //   后者不给 from/to 时默认只算**当月**，而导出是全部历史 ——
    //   两个不同的口径比出来的差值毫无意义（第一版就是这么写错的：6 ≠ 4）。
    //   顺带这也钉住了一件事：两种导出格式给出的条数必须一致。
    const json = await get('/api/export?format=json')
    const total = json.body.transactions.length

    assert.equal(dataLines, total, `CSV 数据行数 ${dataLines} 应当等于 JSON 导出的流水条数 ${total}`)
    assert.ok(!text.includes('第一行\n第二行'), '备注里的换行必须被折成空格')
    assert.ok(text.includes('第一行 第二行'), '折成空格而不是删掉')
  })

  test('GET /api/transactions 不给区间时只返回当月（已知且有意为之的行为）', async () => {
    if (skip) return

    const noRange = await get('/api/transactions?limit=1000')
    const explicit = await get(`/api/transactions?month=${serverMonth}&limit=1000`)

    assert.equal(noRange.body.totalCount, explicit.body.totalCount)

    // 用日期而不是备注来验证：MARK 在当前月也有（预算与统计用例造的），
    // 「备注里没有 MARK」这个断言测不到任何东西。
    const dates = noRange.body.days.flatMap((d) => d.items).map((t) => t.occurredOn)
    assert.ok(dates.length > 0, '前置条件：当月确实有账目')
    for (const date of dates) {
      assert.ok(date.startsWith(serverMonth), `${date} 不该出现在默认区间里`)
    }
  })

  test('CSV 里以 = 开头的备注要被转义（公式注入）', async () => {
    if (skip) return

    const evil = await post('/api/transactions', {
      kind: 'expense',
      amountCents: 100,
      occurredOn: `${serverMonth}-08`,
      note: `=HYPERLINK("http://x","${MARK}")`,
    })
    assert.equal(evil.status, 201)
    created.transactions.push(evil.body.transaction.id)

    const res = await fetch(`${BASE}/api/export?format=csv`, { headers: { cookie } })
    const text = await res.text()

    const line = text.split('\r\n').find((l) => l.includes(MARK))
    assert.ok(line, '那一行在导出里')
    // 前置单引号，且因为含逗号/引号而被整体引住
    assert.match(line, /"'=HYPERLINK/, `公式没有被转义：${line}`)
  })

  test('CSV 的金额列不带引号（带了 Excel 会当字符串，整列求变成 0）', async () => {
    if (skip) return

    const res = await fetch(`${BASE}/api/export?format=csv`, { headers: { cookie } })
    const text = await res.text()
    const line = text.split('\r\n').find((l) => l.includes(MARK) && l.includes('-1.00'))

    assert.ok(line, '应该有一行 -1.00 的支出')
    assert.ok(!line.includes('"-1.00"'), '金额不能被引号包住')
    assert.ok(line.includes(',-1.00,'), `金额应当是裸的 -1.00：${line}`)
  })

  test('JSON 里金额是整数分，且文件自己说明单位', async () => {
    if (skip) return

    const res = await get('/api/export?format=json')
    assert.equal(res.status, 200)

    assert.equal(res.body._meta.amountUnit, 'cent')
    assert.match(res.body._meta.amountUnitNote, /分/)

    const txn = res.body.transactions.find((t) => t.note?.startsWith(MARK))
    assert.ok(txn)
    assert.ok(Number.isInteger(txn.amountCents), '必须是整数，不能是 0.01 这种浮点')
    assert.ok(Array.isArray(res.body.accounts))
    assert.ok(Array.isArray(res.body.categories))
    assert.ok(Array.isArray(res.body.budgets))
    assert.ok(Array.isArray(res.body.recurringRules))
  })

  test('按日期区间导出只包含区间内的流水', async () => {
    if (skip) return

    const res = await get(`/api/export?format=json&from=${serverMonth}-07&to=${serverMonth}-08`)
    const dates = new Set(res.body.transactions.map((t) => t.occurredOn))

    for (const date of dates) {
      assert.ok(date >= `${serverMonth}-07` && date <= `${serverMonth}-08`, `${date} 落在区间外`)
    }
  })
})

// ---------------------------------------------------------------------------
// 写操作的返回形状（Phase 2 定下的约定，Phase 4 的新端点必须同样遵守）
// ---------------------------------------------------------------------------

describe('写操作都返回被改动的资源', () => {
  test('POST /api/recurring 返回完整规则而不是只有 id', async () => {
    if (skip) return

    const res = await post('/api/recurring', {
      kind: 'expense',
      amountCents: 999,
      note: MARK,
      frequency: 'monthly',
      dayOfMonth: 15,
      startsOn: `${serverMonth}-01`,
    })

    assert.equal(res.status, 201)
    created.rules.push(res.body.rule.id)

    // 类型断言拦不住「声明与实现不一致」，只有读响应体才拦得住
    for (const key of ['id', 'kind', 'amountCents', 'frequency', 'dayOfMonth', 'nextOccurrence', 'generatedCount']) {
      assert.ok(key in res.body.rule, `返回的规则里缺少 ${key}`)
    }
    assert.equal(res.body.rule.amountCents, 999)
  })

  test('POST /api/budgets 返回带「已花」的完整预算', async () => {
    if (skip) return

    const res = await post('/api/budgets', { month: shiftMonth(serverMonth, 1), amountCents: 12345 })
    assert.equal(res.status, 200)
    created.budgets.push(res.body.budget.id)

    for (const key of ['id', 'periodMonth', 'amountCents', 'spentCents', 'remainingCents', 'txnCount']) {
      assert.ok(key in res.body.budget, `返回的预算里缺少 ${key}`)
    }
    // 未来的月份没有流水 → 已花为 0，而不是 null
    assert.equal(res.body.budget.spentCents, 0)
    assert.equal(res.body.budget.remainingCents, 12345)
  })

  test('删除不存在的资源是 404 而不是静默成功', async () => {
    if (skip) return

    const missing = '00000000-0000-4000-8000-000000000000'
    assert.equal((await del(`/api/recurring/${missing}`)).status, 404)
    assert.equal((await del(`/api/budgets/${missing}`)).status, 404)
  })

  test('金额在响应里始终是整数（驱动把 bigint 变成过字符串）', async () => {
    if (skip) return

    const res = await get(`/api/stats?month=${serverMonth}`)
    assert.ok(Number.isInteger(res.body.totals.expenseCents), typeof res.body.totals.expenseCents)
    for (const share of res.body.expenseByCategory) {
      assert.ok(Number.isInteger(share.amountCents), `${share.name} 的金额不是整数`)
    }
    for (const day of res.body.daily) {
      assert.ok(Number.isInteger(day.expenseCents))
    }
  })
})

// money 助手在断言失败时用来打印可读金额
void money

// ---------------------------------------------------------------------------
// Gate 4 修复项的回归测试
//
// 这几条都对应一个**曾经真实存在**的缺陷，而且都是静默的：
// 界面上看得到数字、数字看起来也合理，只是错的。
// 不加断言的话，它们会在下一次重构时原样长回来。
// ---------------------------------------------------------------------------

describe('Gate 4 回归', () => {
  test('两页的「日均支出」必须是同一个数', async () => {
    if (skip) return

    const summary = await get(`/api/summary?month=${serverMonth}`)
    const stats = await get(`/api/stats?month=${serverMonth}`)

    // 曾经：概览除「已过天数」、统计除「整月天数」——
    // 同一个 10 月、同一笔 31 元，两页相差 2.6 倍，而两边都没写口径。
    assert.equal(
      stats.body.averageDailyExpenseCents,
      summary.body.averageDailyExpenseCents,
      '统计页与概览页的日均支出必须一致（分母只能有一份实现）',
    )
    assert.equal(typeof stats.body.averageDailyExpenseCents, 'number')
    assert.ok(Number.isInteger(stats.body.averageDailyExpenseCents))
  })

  test('同一屏上的数字必须互相自洽：每日之和 == 月合计', async () => {
    if (skip) return

    const res = await get(`/api/stats?month=${serverMonth}&months=6`)
    const dailySum = res.body.daily.reduce((acc, d) => acc + d.expenseCents, 0)
    const shareSum = res.body.expenseByCategory.reduce((acc, s) => acc + s.amountCents, 0)

    assert.equal(dailySum, res.body.totals.expenseCents, '每日之和 != 月合计')
    assert.equal(shareSum, res.body.totals.expenseCents, '分类之和 != 月合计')
    // 分类按一级聚合，所以占比之和恒等于 1（不能有重复计数）
    const shareRatio = res.body.expenseByCategory.reduce((acc, s) => acc + s.share, 0)
    assert.ok(Math.abs(shareRatio - 1) < 1e-9, `占比之和应当恰好是 1，实际 ${shareRatio}`)
  })

  test('给子分类设预算会被拒（否则它的「已花」恒为 0）', async () => {
    if (skip) return

    const parent = await post('/api/categories', { name: `${MARK}住`, kind: 'expense', icon: 'Home' })
    foodParentId = parent.body.category.id
    created.categories.push(foodParentId)

    const child = await post('/api/categories', {
      name: `${MARK}水电`,
      kind: 'expense',
      parentId: foodParentId,
    })
    created.categories.push(child.body.category.id)

    const res = await post('/api/budgets', {
      month: serverMonth,
      categoryId: child.body.category.id,
      amountCents: 5000,
    })

    // 曾经会 200，然后返回 spentCents: 0 —— 「这个月没花钱」的假象，
    // 而同一笔支出在父预算里是算进去的，两行还并排显示在设置页。
    assert.equal(res.status, 400)
    assert.equal(res.body.code, 'invalid_category_level')
  })

  test('上月只有转账时，不能说「上月没有任何记录」', async () => {
    if (skip) return

    // 造一个「只有转账」的月份
    const lonely = shiftMonth(serverMonth, -5)
    const txn = await post('/api/transactions', {
      kind: 'transfer',
      amountCents: 1000,
      occurredOn: `${lonely}-10`,
      accountId: accounts[0].id,
      toAccountId: accounts[1].id,
      note: MARK,
    })
    assert.equal(txn.status, 201)
    created.transactions.push(txn.body.transaction.id)

    const res = await get(`/api/stats?month=${shiftMonth(lonely, 1)}&months=3`)
    const point = res.body.monthlyTrend.find((p) => p.month === lonely)

    if (res.body.previous === null) {
      // 结论是「无法比较」，那这就必须是真的：上月确实没有收支
      assert.equal(point.expenseCents, 0)
      assert.equal(point.incomeCents, 0)
    } else {
      // 或者结论是「可以比较」，那上月就必须真的有收支
      assert.ok(
        res.body.previous.expenseCents > 0 || res.body.previous.incomeCents > 0,
        '说「有上月可比」时上月必须有支出或收入 —— 只有转账不算',
      )
    }
  })

  test('yearly 忽略 dayOfMonth，日期永远跟着 startsOn 走', async () => {
    if (skip) return

    const res = await post('/api/recurring', {
      kind: 'expense',
      amountCents: 100,
      note: MARK,
      frequency: 'yearly',
      // 界面不会产生这个组合，但 API 能到达 ——
      // 而它会让「开始日期 2/15」的规则实际发生在每年 2/28。
      dayOfMonth: 31,
      startsOn: '2026-02-15',
    })

    assert.equal(res.status, 201)
    created.rules.push(res.body.rule.id)
    assert.equal(res.body.rule.nextOccurrence, '2027-02-15', '应当跟着 startsOn，而不是 dayOfMonth')
  })

  test('导出区间反了要被拒，而不是静默返回 0 行', async () => {
    if (skip) return

    const res = await get(`/api/export?format=json&from=${serverMonth}-10&to=${serverMonth}-01`)
    assert.equal(res.status, 400, '「导出成功但文件是空的」是个很难发现的错')
    assert.match(res.body.error, /开始日期/)
  })

  test('补生成返回 pending，调用方据此决定要不要再来一轮', async () => {
    if (skip) return

    const res = await post('/api/recurring/run', {})
    assert.equal(res.status, 200)
    assert.equal(typeof res.body.pending, 'boolean', 'pending 必须是布尔值，不能是 undefined')
    assert.equal(typeof res.body.created, 'number')
    assert.equal(typeof res.body.rules, 'number')
  })

  test('CSV 里转账不带符号（它不是支出也不是收入）', async () => {
    if (skip) return

    const res = await fetch(`${BASE}/api/export?format=csv`, { headers: { cookie } })
    const text = await res.text()

    const line = text.split('\r\n').find((l) => l.includes(MARK) && l.includes('转账'))
    assert.ok(line, '应当有一行转账')
    assert.ok(line.includes(',10.00,'), `转账金额不带负号：${line}`)
    assert.ok(!line.includes(',-10.00,'), '转账带负号会让它被当成一笔支出，与概览对不上')
  })
})
