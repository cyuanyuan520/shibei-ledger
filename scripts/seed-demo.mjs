/**
 * 演示数据。
 *
 *   npm run seed:demo              # 库里已经有数据时会拒绝
 *   npm run seed:demo -- --force   # 清掉流水/预算/周期规则后重新灌
 *   npm run seed:demo -- --force --months=12
 *
 * ── 为什么要有这个脚本 ──
 *
 * 空账本看不出任何东西：统计页全是 0，日历全是空格，趋势是一条平线。
 * 而手动记二十笔来试界面是没人会做的事 —— 于是「这个功能到底好不好用」
 * 永远没有答案。这个脚本把账本一次性填到一个有说服力的状态。
 *
 * ── 三条设计约束 ──
 *
 * 1. **确定性**。用固定的伪随机种子，不用 Math.random。
 *    每次跑出来一模一样的账本，否则「昨天那张截图和今天这张不一样」
 *    会让人怀疑是不是代码变了。
 *
 * 2. **有缺口**。当月刻意空掉几天 —— 日历的「哪几天没记」是它的核心价值，
 *    而一个满格的日历看不出这件事。周末更容易断，所以缺口偏向周末。
 *
 * 3. **可清理**。--force 走的是「删光再灌」，不做局部回滚 ——
 *    一个半清半留的状态比两种极端都难解释。
 */
/*
 * 环境变量由 Node 原生的 `--env-file` 载入（见 package.json 的 seed:demo），
 * 不引 dotenv —— 为了读一个文件而多一个运行时依赖不划算，
 * 而 Node 从 20.6 起就内置了这件事。
 *
 * 数据库客户端只在清理时用得上（且是可选路径）；写入全部走 HTTP。
 */
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173'
const KEY = process.env.APP_ACCESS_KEY ?? ''

const args = process.argv.slice(2)
const force = args.includes('--force')
const monthsArg = args.find((a) => a.startsWith('--months='))
const MONTHS = monthsArg ? Number(monthsArg.split('=')[1]) : 6

if (!KEY) {
  console.error(
    `缺少 APP_ACCESS_KEY。

` +
      `  .env.local 里存的是口令的**哈希**（APP_ACCESS_KEY_HASH），
` +
      `  而这里需要明文 —— 哈希反推不回口令，这是它存在的意义。

` +
      `  显式传进来：
` +
      `    APP_ACCESS_KEY="你的口令" npm run seed:demo
`,
  )
  process.exit(1)
}

// ── 确定性伪随机 ──────────────────────────────────────────────────────────
//
// 用 mulberry32：一行实现、周期够长、分布够均匀。
// 关键是**同一种子每次给同一串数**，而 Math.random 做不到。
let seed = 0x5eed_1ed6
function rand() {
  seed |= 0
  seed = (seed + 0x6d2b_79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

const pick = (list) => list[Math.floor(rand() * list.length)]
const between = (min, max) => Math.round((min + rand() * (max - min)) / 50) * 50

// ── HTTP ──────────────────────────────────────────────────────────────────

let cookie = ''

async function api(path, init = {}) {
  const headers = { ...(init.headers ?? {}) }
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  if (cookie) headers.cookie = cookie

  const res = await fetch(`${BASE}${path}`, { ...init, headers })
  const text = await res.text()
  let body
  try {
    body = text ? JSON.parse(text) : undefined
  } catch {
    body = text
  }
  if (!res.ok) {
    throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status} ${JSON.stringify(body)}`)
  }
  return body
}

// ── 日期 ──────────────────────────────────────────────────────────────────

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function monthKey(offset) {
  const now = new Date()
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function dateKey(month, day) {
  const last = daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)))
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
}

/** 与 monthKey(0) 同义。单独写一个是因为规则块里用得多，读起来更短。 */
function thisMonthOf() {
  return monthKey(0)
}

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** 0 = 周日 */
function weekdayOf(key) {
  return new Date(`${key}T00:00:00Z`).getUTCDay()
}

// ── 内容池 ────────────────────────────────────────────────────────────────

/** 平日的一天：通勤 + 吃饭 */
const WEEKDAY = [
  ['餐饮', '早餐', [600, 1500], '现金', ['豆浆油条', '包子', '便利店']],
  ['餐饮', '午餐', [1800, 4000], '微信钱包', ['和同事一起吃', '食堂', '外卖', '']],
  ['交通', '公交地铁', [400, 1200], '支付宝', ['', '', '通勤']],
  ['餐饮', '晚餐', [2500, 8000], '微信钱包', ['', '', '自己做的', '和家里人']],
  ['餐饮', '饮料', [800, 2200], '微信钱包', ['', '下午一杯']],
  ['购物', '日用品', [1500, 9000], '支付宝', ['', '洗衣液', '纸巾和垃圾袋']],
  ['餐饮', '水果', [1200, 4500], '现金', ['']],
  ['交通', '打车', [1500, 4500], '支付宝', ['加班晚了', '赶时间', '']],
  ['娱乐', '订阅会员', [1500, 3000], '微信钱包', ['']],
]

/** 周末：社交 + 玩乐 */
const WEEKEND = [
  ['餐饮', '聚餐', [8000, 22000], '微信钱包', ['和同事聚餐', '朋友生日', '家庭日', '']],
  ['娱乐', '电影演出', [4500, 12000], '微信钱包', ['周末场', '和朋友一起', '']],
  ['购物', '服饰', [12000, 45000], '支付宝', ['', '换季', '一双鞋']],
  ['娱乐', '运动健身', [3000, 9000], '支付宝', ['球场费', '健身房', '']],
  ['交通', '打车', [1800, 5200], '支付宝', ['回家', '']],
  ['学习', '书籍', [3000, 8000], '微信钱包', ['', '技术书']],
  ['医疗', '药品', [2000, 9000], '现金', ['感冒', '嗓子不舒服']],
  ['人情', '礼物', [8000, 30000], '微信钱包', ['生日礼物', '']],
  ['购物', '数码', [9900, 89900], '信用卡', ['', '键盘', '耳机']],
  ['娱乐', '旅行', [40000, 180000], '储蓄卡', ['短途旅行', '']],
  ['购物', '宠物', [3000, 12000], '微信钱包', ['猫粮', '驱虫']],
  ['餐饮', '夜宵', [2000, 6000], '微信钱包', ['', '烧烤']],
]

/**
 * 算出这个月要**空掉**哪几天。
 *
 * ★ 不能靠「每天独立掷 8% 的骰子」。
 *   实测有一次跑出来当月 12 天一个缺口都没有 —— 而日历的核心价值就是
 *   「哪几天忘了记」，一个满格的日历把要看的功能藏起来了。
 *   随机造数据最容易犯的错就是这个：造得太完美，于是要验的东西反而看不见。
 *
 * 改成先算出**确定数量**的缺口（约 16%），再按权重抽哪几天。
 * 权重让周末更容易被抽中 —— 真实使用里周末更容易忘。
 *
 * 固定支出占的日子（房租 1 号、工资 10 号、还款 15 号）永远不算缺口：
 * 那些不是「记的」，是规则生成的。
 */
function chooseSkips(month, lastDay, occupied) {
  const candidates = []
  for (let day = 1; day <= lastDay; day += 1) {
    // ① 周期规则已经在那天生成过账的日子
    // ② 下面几条固定支出的日子
    //
    // ★ ① 是踩过一次才加上的：第一版只在生成流水时跳过随机选中的日子，
    //   而周期规则的补生成是在那之后跑的 —— 它把我空掉的 3 号（每天一瓶水、
    //   那周的周六健身房）和 12 号（音乐会员）又填了回来。
    //   于是一份「保证有缺口」的数据跑出来一个缺口都没有。
    //   顺序错了，约束就形同虚设。
    if (occupied.has(day)) continue
    if (day === 1 || day === 10 || day === 15) continue
    const weekday = weekdayOf(dateKey(month, day))
    candidates.push({ day, weight: weekday === 0 || weekday === 6 ? 3 : 1 })
  }

  const target = Math.max(2, Math.round(candidates.length * 0.16))
  const pool = [...candidates]
  const picked = new Set()

  while (picked.size < target && pool.length > 0) {
    const total = pool.reduce((sum, item) => sum + item.weight, 0)
    let point = rand() * total
    let index = 0
    while (index < pool.length - 1 && (point -= pool[index].weight) > 0) index += 1
    picked.add(pool[index].day)
    pool.splice(index, 1)
  }

  return picked
}

async function main() {
  console.log(`\n拾贝记账 · 演示数据\n  目标 ${BASE}\n  跨度 ${MONTHS} 个月\n`)

  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: KEY }),
  })
  if (!login.ok) {
    console.error(`  登录失败（${login.status}）。检查 APP_ACCESS_KEY 是否与服务器上的一致。`)
    process.exit(1)
  }
  cookie = (login.headers.getSetCookie()[0] ?? '').split(';')[0]
  console.log('  ✓ 已登录')

  // ── 安全检查 ──────────────────────────────────────────────────────────
  /*
   * ★ 一定要带全史区间。
   *
   * 这个探测原先写的是 `/api/transactions?limit=1000` —— 而不带 from/to 时
   * 它**默认只返回当月**。
   *
   * `b8d0144` 修掉了清理那半边（同样是因为当月口径，只删了当月），
   * 却把**决定要不要清理**的这一半留在了原样。于是：
   *
   *   下个月 1 号打开（当月还没有流水），或手动清过当月
   *     → before.totalCount === 0
   *     → 既不拦也不清
   *     → 往已有的全史数据上**追加**约 350 笔
   *     → 而日志仍然打印「累计 349 笔」、「本月 31 笔」—— 全部正常
   *
   * 实测同一句话在真实库上的差别：
   *   当月口径      totalCount = 31
   *   全史口径      368 笔，跨 7 个月
   *
   * 只取 1 条 —— 这里只需要知道「有」还是「没有」。
   */
  const FULL_HISTORY = 'from=1970-01-01&to=2999-12-31&limit=1'
  const before = await api(`/api/transactions?${FULL_HISTORY}`)
  if (before.totalCount > 0 && !force) {
    console.error(
      `\n  库里已经有 ${before.totalCount} 笔流水，不覆盖。\n` +
        `  想好了再跑：npm run seed:demo -- --force\n` +
        `\n  ⚠ --force 会清空全部流水、预算与周期规则（分类与账户保留）。`,
    )
    process.exit(1)
  }

  if (before.totalCount > 0) {
    console.log(`\n  清空既有数据…`)

    /*
     * ★ 必须带一个覆盖全史的区间。
     *
     * `GET /api/transactions` 不给 from/to 时**默认只返回当月** ——
     * 于是第一版只删掉了当月，前几个月的全部留下，再灌一次就变成累积
     * （跑两次得到约两倍的数据），而输出里「累计 349 笔」看起来完全正常。
     *
     * 接口一次最多 1000 条，所以循环删到空为止。
     */
    for (let round = 0; round < 60; round += 1) {
      const page = await api(`/api/transactions?from=1970-01-01&to=2999-12-31&limit=1000`)
      if (page.days.length === 0) break
      for (const day of page.days) {
        for (const item of day.items) await api(`/api/transactions/${item.id}`, { method: 'DELETE' })
      }
    }
    for (const budget of (await api(`/api/budgets?month=${monthKey(0)}`)).categories) {
      await api(`/api/budgets/${budget.id}`, { method: 'DELETE' })
    }
    for (const rule of (await api('/api/recurring')).rules) {
      await api(`/api/recurring/${rule.id}`, { method: 'DELETE' })
    }
    console.log('  ✓ 已清空')
  }

  // ── 找到要用的账户与分类 ──────────────────────────────────────────────
  const categories = await api('/api/categories')
  const accounts = await api('/api/accounts')

  function categoryId(parentName, childName) {
    const parent = categories.tree.expense.find((p) => p.name === parentName)
    if (!parent) throw new Error(`找不到一级分类「${parentName}」`)
    if (!childName) return parent.id
    const child = parent.children.find((c) => c.name === childName)
    if (!child) throw new Error(`找不到子分类「${parentName} › ${childName}」`)
    return child.id
  }

  function accountId(name) {
    const account = accounts.accounts.find((a) => a.name === name)
    if (!account) throw new Error(`找不到账户「${name}」`)
    return account.id
  }

  const txn = (body) => api('/api/transactions', { method: 'POST', body: JSON.stringify(body) })

  // 当月键。规则、预算、汇总都要用，所以先算出来。
  const thisMonth = monthKey(0)

  // ── 周期规则（必须在生成日常流水**之前**） ────────────────────────────
  //
  // ★ 顺序很关键。
  //
  // 第一版把规则放在最后，于是它把我刻意空掉的日子又填了回来
  // （每天一瓶水、周六的健身房、12 号的音乐会员），
  // 一份「保证有缺口」的数据跑出来一个缺口都没有。
  //
  // 先把规则跑完，再问「这个月哪些天已经有账了」，然后只从剩下的日子里挑缺口 ——
  // 这样「有缺口」这个约束才真的成立。
  const rules = [
    {
      kind: 'expense',
      amountCents: 320000,
      categoryId: categoryId('居住', '房租'),
      accountId: accountId('储蓄卡'),
      note: '房租',
      frequency: 'monthly',
      dayOfMonth: 1,
      startsOn: dateKey(monthKey(-1), 1),
    },
    {
      kind: 'expense',
      amountCents: 1500,
      categoryId: categoryId('娱乐', '订阅会员'),
      accountId: accountId('微信钱包'),
      note: '音乐会员',
      frequency: 'monthly',
      dayOfMonth: 12,
      startsOn: dateKey(thisMonthOf(), 1),
    },
    {
      kind: 'expense',
      amountCents: 2500,
      categoryId: categoryId('餐饮', '饮料'),
      accountId: accountId('微信钱包'),
      note: '每天一瓶水',
      frequency: 'daily',
      startsOn: dateKey(thisMonthOf(), 1),
      endsOn: dateKey(thisMonthOf(), 3),
    },
    {
      kind: 'expense',
      amountCents: 9900,
      categoryId: categoryId('娱乐', '运动健身'),
      accountId: accountId('支付宝'),
      note: '健身房',
      frequency: 'weekly',
      dayOfWeek: 6,
      startsOn: dateKey(thisMonthOf(), 1),
    },
  ]

  for (const rule of rules) {
    await api('/api/recurring', { method: 'POST', body: JSON.stringify(rule) })
  }
  const run = await api('/api/recurring/run', { method: 'POST' })
  console.log(`  ✓ 周期规则 ${rules.length} 条，补生成 ${run.created} 笔`)

  /*
   * 规则占用了当月哪几天。
   *
   * 用「已经过 txn() 的那几笔」而不是把规则里的日期再算一遍 ——
   * 后者等于把日期推算法复制一份，而两份实现迟早不一致（这个坑在这个项目里
   * 已经踩过两次：日均支出、『·』的规矩）。
   */
  const occupied = new Set()
  const june = await api(`/api/stats?month=${thisMonth}&months=2`)
  for (const day of june.daily) {
    if (day.date.slice(0, 7) !== thisMonth) continue
    if (day.expenseCents > 0 || day.incomeCents > 0) occupied.add(Number(day.date.slice(8, 10)))
  }

  // ── 逐月生成 ──────────────────────────────────────────────────────────
  const TODAY = todayKey()
  let created = 0

  for (let offset = -(MONTHS - 1); offset <= 0; offset += 1) {
    const month = monthKey(offset)
    const isCurrent = offset === 0
    const lastDay = isCurrent ? Number(TODAY.slice(8, 10)) : daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)))

    // 固定支出：房租（1 号）
    await txn({
      kind: 'expense',
      amountCents: 320000,
      occurredOn: dateKey(month, 1),
      categoryId: categoryId('居住', '房租'),
      accountId: accountId('储蓄卡'),
      note: '房租',
    })
    created += 1

    // 固定收入：工资（10 号）
    if (lastDay >= 10) {
      await txn({
        kind: 'income',
        amountCents: 1850000 + between(-5000, 5000),
        occurredOn: dateKey(month, 10),
        categoryId: null,
        accountId: accountId('储蓄卡'),
        note: '工资',
      })
      created += 1
    }

    // 信用卡还款：每月 15 号的转账
    if (lastDay >= 15) {
      await txn({
        kind: 'transfer',
        amountCents: between(120000, 380000),
        occurredOn: dateKey(month, 15),
        accountId: accountId('储蓄卡'),
        toAccountId: accountId('信用卡'),
        note: '还信用卡',
      })
      created += 1
    }

    // 日常流水
    // 只有当月需要避开规则占用的日子（其它月份的缺口看不出来，也没关系）
    const skips = chooseSkips(month, lastDay, isCurrent ? occupied : new Set())

    for (let day = 1; day <= lastDay; day += 1) {
      if (skips.has(day)) continue

      const key = dateKey(month, day)
      const weekday = weekdayOf(key)
      const isWeekend = weekday === 0 || weekday === 6
      const pool = isWeekend ? WEEKEND : WEEKDAY
      // 周末 2–4 笔，平日 1–3 笔
      const count = isWeekend ? 2 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 3)

      for (let n = 0; n < count; n += 1) {
        const [parent, child, [min, max], account, notes] = pick(pool)
        await txn({
          kind: 'expense',
          amountCents: between(min, max),
          occurredOn: key,
          categoryId: categoryId(parent, child),
          accountId: accountId(account),
          note: pick(notes),
        })
        created += 1
      }
    }

    process.stdout.write(`  · ${month}  累计 ${created} 笔\n`)
  }

  // ── 预算 ──────────────────────────────────────────────────────────────
  for (const [parent, cents] of [
    [null, 900000],
    ['餐饮', 180000],
    ['交通', 60000],
    ['购物', 120000],
    ['娱乐', 80000],
  ]) {
    await api('/api/budgets', {
      method: 'POST',
      body: JSON.stringify({
        month: thisMonth,
        categoryId: parent === null ? null : categoryId(parent, null),
        amountCents: cents,
      }),
    })
  }
  console.log('  ✓ 预算 5 条（其中「交通」会超支，用来验超支的显示）')

  // ── 汇总 ──────────────────────────────────────────────────────────────
  const stats = await api(`/api/stats?month=${thisMonth}&months=${MONTHS}`)
  const budgets = await api(`/api/budgets?month=${thisMonth}`)

  console.log(`\n完成。`)
  console.log(`  本月   ${stats.totals.count} 笔 · 支出 ${(stats.totals.expenseCents / 100).toFixed(2)} · 收入 ${(stats.totals.incomeCents / 100).toFixed(2)}`)
  console.log(`  分类   ${stats.expenseByCategory.map((c) => `${c.name} ${(c.amountCents / 100).toFixed(0)}`).join(' · ')}`)
  // ★ daily 是「当月每一天一格」，不是「已过几天」。
  //   这两个数在月中能差一倍，而把它们说成同一个东西，看输出的人会以为
  //   数据造错了（「才 12 号怎么就 31 天了」）。
  const elapsed = stats.daily.filter((d) => d.date <= TODAY).length
  const recorded = stats.daily.filter((d) => d.expenseCents > 0 || d.incomeCents > 0).length
  console.log(`  日历   本月 ${stats.daily.length} 天，已过 ${elapsed} 天，其中 ${recorded} 天有记录（${elapsed - recorded} 天是缺口）`)
  if (budgets.overall) {
    console.log(`  预算   总 ${(budgets.overall.spentCents / 100).toFixed(0)} / ${(budgets.overall.amountCents / 100).toFixed(0)}`)
    for (const b of budgets.categories) {
      const over = b.remainingCents < 0 ? ` ⚠ 超支 ${(-b.remainingCents / 100).toFixed(0)}` : ''
      console.log(`         ${b.categoryName} ${(b.spentCents / 100).toFixed(0)} / ${(b.amountCents / 100).toFixed(0)}${over}`)
    }
  }
  console.log(`\n打开 ${BASE} 看效果。数据库连接仅供清理用，实际写入全部走 HTTP。`)
}

await main()
