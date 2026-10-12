/**
 * GET /api/export?format=json|csv —— 数据导出。
 *
 * ── 两种格式的分工 ──
 *
 *   JSON  机器可读的**完整转储**，字段名与单位在 `_meta` 里自解释。
 *         这是「把账本带走」的格式，也是将来做导入时要读的格式。
 *   CSV   给人看的**流水表**，Excel / Numbers 直接打得开。
 *
 * 两者刻意不做成同一份数据的两种写法：CSV 里金额是带符号的元（人可以读），
 * JSON 里金额是整数分（不会因为浮点而丢精度）。混着来只会两边都做不好。
 *
 * ── CSV 上必须处理的两个坑 ──
 *
 * 1. **UTF-8 BOM**。没有 BOM 时 Excel（尤其中文版）会按 GBK 解读这个文件，
 *    于是「午餐」变成「åˆé¤」。这不是「有些浏览器的问题」——
 *    是所有 Windows 上的 Excel 都这样。
 *
 * 2. **公式注入**。备注是用户自己输入的，而以 `=` `+` `-` `@` 开头的单元格
 *    会被 Excel 当作公式求值。`=HYPERLINK(...)` 之类已经是被用滥的攻击手法。
 *    所以文本字段里这些开头的字符要加一个前置单引号。
 *    ⚠ 只能对**文本**字段做 —— 金额字段本来就可能以 `-` 开头，
 *    给它加引号会让 Excel 把数字当字符串，整列求和变成 0。
 */
import type { ExportQueryInput } from './_lib/validators.ts'
import { sql } from './_lib/db.ts'
import { toCents } from './_lib/money.ts'
import { json, parseQuery, route } from './_lib/route.ts'
import { ApiError } from './_lib/http.ts'
import { exportQuerySchema } from './_lib/validators.ts'

const EXPORT_VERSION = 1

/**
 * 一次导出最多多少笔。
 *
 * Vercel 函数的响应体有上限（量级 4.5 MB），而 JSON 里一笔流水约 250 B ——
 * 约 1.8 万笔就会撞顶。撞顶的表现是**浏览器里的下载失败**，不是静默损坏，
 * 但对一个语义为「把账本带走」的动作来说，「点了之后什么都没有」同样是坑。
 *
 * 所以在生成之前先数一下，超了就给一句能照做的提示
 * （缩小日期区间，或改用 CSV —— CSV 每行约 100 B，能装得多得多）。
 */
const MAX_ROWS = 20_000

interface RawRow {
  id: string
  kind: string
  amount_cents: string | number
  occurred_on: string
  note: string
  category_name: string | null
  parent_category_name: string | null
  account_name: string | null
  to_account_name: string | null
  recurring_rule_id: string | null
  created_at: string
}

export default route({
  GET: async (req, res) => {
    const query = parseQuery(req, exportQuerySchema)
    const range = resolveRange(query)

    // 先数一遍再决定要不要接着做。多一次往返是可以接受的 ——
    // 导出不是个热路径，而它比「下载到一半失败」便宜得多。
    const exceeded = await countOverLimit(range)
    if (exceeded) {
      throw new ApiError(
        413,
        `这个区间有 ${exceeded} 笔，一次最多导出 ${MAX_ROWS} 笔。请缩小日期范围，或者改用 CSV —— CSV 每行小得多。`,
        'export_too_large',
      )
    }

    const [transactions, accounts, categories, budgets, recurringRules] = await Promise.all([
      loadTransactionRows(range),
      sql()`select id, name, kind, icon, initial_balance_cents, include_in_net_worth, sort_order, archived_at from accounts order by sort_order`,
      sql()`select id, name, kind, parent_id, icon, sort_order, is_system, archived_at from categories order by sort_order`,
      sql()`select id, period_month::text, category_id, amount_cents from budgets order by period_month`,
      sql()`select id, kind, amount_cents, category_id, account_id, to_account_id, note, frequency, interval_count, day_of_month, day_of_week, starts_on::text, ends_on::text, last_generated_on::text, is_active from recurring_rules order by created_at`,
    ])

    const stamp = new Date().toISOString()

    if (query.format === 'csv') {
      sendCsv(res, transactions, stamp)
      return
    }

    sendFile(
      res,
      JSON.stringify(
        {
          _meta: {
            app: '拾贝记账',
            version: EXPORT_VERSION,
            exportedAt: stamp,
            range,
            // 单位必须写进文件本身。少这一句，一个月后打开这个文件的人
            // （包括自己）看到 `1820` 无法判断它是 ¥1820 还是 ¥18.20。
            amountUnit: 'cent',
            amountUnitNote: '所有金额字段的单位是「分」，整数。1820 表示 ¥18.20。',
            dateFormat: 'YYYY-MM-DD',
            note: 'transactions 按日期倒序。budgets 的 period_day 已归一为当月 1 号。',
          },
          accounts,
          categories,
          budgets,
          recurringRules,
          transactions: transactions.map((row) => ({
            id: row.id,
            kind: row.kind,
            amountCents: toCents(row.amount_cents),
            occurredOn: row.occurred_on,
            note: row.note,
            category: row.category_name,
            parentCategory: row.parent_category_name,
            account: row.account_name,
            toAccount: row.to_account_name,
            recurringRuleId: row.recurring_rule_id,
            createdAt: row.created_at,
          })),
        },
        null,
        2,
      ),
      'application/json; charset=utf-8',
      `shibei-ledger-${stamp.slice(0, 10)}.json`,
    )
  },
})

/**
 * 默认导出**全部**历史。
 *
 * 不默认「最近一年」之类的窗口：导出这个动作的语义就是「把账本拿走」，
 * 而一个悄悄截断的默认值会让用户在几年后才发现少了东西 ——
 * 那时原始数据已经没了。
 */
function resolveRange(query: ExportQueryInput): { from: string | null; to: string | null } {
  return { from: query.from ?? null, to: query.to ?? null }
}

async function countOverLimit(range: { from: string | null; to: string | null }): Promise<number> {
  const [row] = (await sql()`
    select count(*) as total
    from transactions
    where (${range.from}::date is null or occurred_on >= ${range.from}::date)
      and (${range.to}::date is null or occurred_on <= ${range.to}::date)
  `) as unknown as Array<{ total: string | number }>

  const total = Number(row?.total ?? 0)
  return total > MAX_ROWS ? total : 0
}

async function loadTransactionRows(range: { from: string | null; to: string | null }): Promise<RawRow[]> {
  return (await sql()`
    select
      t.id,
      t.kind,
      t.amount_cents,
      t.occurred_on::text as occurred_on,
      t.note,
      c.name as category_name,
      p.name as parent_category_name,
      a.name as account_name,
      ta.name as to_account_name,
      t.recurring_rule_id,
      t.created_at::text as created_at
    from transactions t
    left join categories c on c.id = t.category_id
    left join categories p on p.id = c.parent_id
    left join accounts a on a.id = t.account_id
    left join accounts ta on ta.id = t.to_account_id
    where (${range.from}::date is null or t.occurred_on >= ${range.from}::date)
      and (${range.to}::date is null or t.occurred_on <= ${range.to}::date)
    order by t.occurred_on desc, t.created_at desc
  `) as unknown as RawRow[]
}

const KIND_CSV: Record<string, string> = { expense: '支出', income: '收入', transfer: '转账' }

/** 单元格里的换行会破坏 CSV 的行结构，一律折成空格 */
function cell(value: string | null | undefined): string {
  const text = (value ?? '').replace(/[\r\n]+/g, ' ').trim()
  if (text === '') return ''

  // 公式注入防护。只对文本字段做 —— 见文件头的说明。
  const guarded = /^[=+\-@\t]/.test(text) ? `'${text}` : text

  // 含分隔符、引号或引号开头的字段要用双引号包起来，内部引号翻倍
  return /[",]/.test(guarded) || guarded.startsWith("'") ? `"${guarded.replaceAll('"', '""')}"` : guarded
}

/**
 * CSV 里的金额。
 *
 * 支出为负、收入为正 —— 于是「求和」在表格里直接等于结余。
 *
 * ★ 转账**不带符号**。
 *   单式记账下的一笔转账既不是支出也不是收入：钱从 A 到 B，总额没变。
 *   给它加负号会与「−18.20 表示支出」这条规则矛盾（类型列写「转账」
 *   而金额是负数），而求和时它会被当成一笔支出，与概览小票上的数字对不上。
 *   不带符号至少是诚实的：这是个「金额」，不是「收支」。
 */
function signedYuan(kind: string, amountCents: number): string {
  const yuan = (amountCents / 100).toFixed(2)
  if (kind === 'income') return yuan
  if (kind === 'transfer') return yuan
  return `-${yuan}`
}

function sendCsv(
  res: Parameters<typeof json>[0],
  rows: RawRow[],
  stamp: string,
): void {
  const header = ['日期', '类型', '金额(元)', '一级分类', '二级分类', '账户', '转入账户', '备注', '来源规则', '记录时间']

  const lines = rows.map((row) =>
    [
      row.occurred_on,
      KIND_CSV[row.kind] ?? row.kind,
      // 金额不加引号：加了 Excel 会把整列当字符串，求和变成 0
      signedYuan(row.kind, toCents(row.amount_cents)),
      cell(row.parent_category_name ?? row.category_name),
      cell(row.parent_category_name ? row.category_name : null),
      cell(row.account_name),
      cell(row.to_account_name),
      cell(row.note),
      cell(row.recurring_rule_id ? '周期记账' : '手工'),
      cell(row.created_at.replace('T', ' ').slice(0, 19)),
    ].join(','),
  )

  const body = `\uFEFF${[header.join(','), ...lines].join('\r\n')}\r\n`
  sendFile(res, body, 'text/csv; charset=utf-8', `shibei-ledger-${stamp.slice(0, 10)}.csv`)
}

function sendFile(
  res: Parameters<typeof json>[0],
  body: string,
  contentType: string,
  filename: string,
): void {
  if (res.headersSent || res.writableEnded) return

  res.statusCode = 200
  res.setHeader('content-type', contentType)
  // 文件名保持纯 ASCII：带中文的名字要用 RFC 5987 的 filename* 才能过，
  // 而各浏览器对这个扩展的支持历史很不一致。
  res.setHeader('content-disposition', `attachment; filename="${filename}"`)
  res.setHeader('cache-control', 'no-store, max-age=0')
  res.setHeader('content-length', Buffer.byteLength(body, 'utf8'))
  res.end(body)
}
