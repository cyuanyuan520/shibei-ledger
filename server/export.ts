/** JSON 导出全部数据，金额为整数分；CSV 导出流水，金额为元，文本字段防止公式注入。 */
import type { ExportQueryInput } from './_lib/validators.ts'
import { sql } from './_lib/db.ts'
import { toCents } from './_lib/money.ts'
import { json, parseQuery, route } from './_lib/route.ts'
import { ApiError } from './_lib/http.ts'
import { exportQuerySchema } from './_lib/validators.ts'

const EXPORT_VERSION = 1

/** 限制单次导出笔数，避免超过平台响应大小限制。 */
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

    // 生成文件前检查条数，超限时返回可操作的提示。
    const exceeded = await countOverLimit(range)
    if (exceeded) {
      throw new ApiError(
        413,
        `共 ${exceeded} 笔，单次最多导出 ${MAX_ROWS} 笔。请通过 from、to 参数缩小日期范围。`,
        'export_too_large',
      )
    }

    const [transactions, accounts, categories, budgets, recurringRules] = await Promise.all([
      loadTransactionRows(range),
      sql()`select id, name, kind, icon, initial_balance_cents, balance_adjustment_cents, include_in_net_worth, sort_order from accounts order by sort_order`,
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
            // 文件内注明金额单位，避免元与分混淆。
            amountUnit: 'cent',
            amountUnitNote: '金额单位为分，1820 表示 ¥18.20。',
            dateFormat: 'YYYY-MM-DD',
            note: '流水按日期倒序；预算的 period_month 为当月 1 号。',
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

/** 未指定日期范围时导出全部历史记录。 */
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

/** CSV 支出金额为负，收入与转账金额为正；汇总收支须排除转账。 */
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
  // 使用 ASCII 文件名，兼容浏览器下载。
  res.setHeader('content-disposition', `attachment; filename="${filename}"`)
  res.setHeader('cache-control', 'no-store, max-age=0')
  res.setHeader('content-length', Buffer.byteLength(body, 'utf8'))
  res.end(body)
}
