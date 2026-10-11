/**
 * /api/accounts —— 账户列表与新建。
 *
 * 余额是推导出来的，不是存下来的。
 * 任何「余额缓存字段」迟早会和流水对不上，而对不上的账本比没有账本更糟 ——
 * 用户会开始怀疑每一笔数字。所以这里每次都由流水现算，靠
 * txn_account_idx 索引撑住性能（个人账簿的流水量级下，这条聚合是微秒级）。
 */
import type { AccountDto, AccountsResponse } from '../../shared/contracts.ts'
import type { AccountKind } from '../../shared/domain.ts'
import { db, sql } from '../_lib/db.ts'
import { toCents } from '../_lib/money.ts'
import { json, parseBody, route } from '../_lib/route.ts'
import { accountCreateSchema } from '../_lib/validators.ts'
import { accounts } from '../../db/schema.ts'

interface RawAccountRow {
  id: string
  name: string
  kind: string
  icon: string
  initial_balance_cents: string | number
  balance_cents: string | number | null
  include_in_net_worth: boolean
  sort_order: number
  archived_at: Date | string | null
  txn_count: string | number
}

function toDto(row: RawAccountRow): AccountDto {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as AccountKind,
    icon: String(row.icon),
    initialBalanceCents: toCents(row.initial_balance_cents),
    balanceCents: toCents(row.balance_cents),
    includeInNetWorth: Boolean(row.include_in_net_worth),
    sortOrder: Number(row.sort_order),
    archived: row.archived_at !== null,
    transactionCount: Number(row.txn_count),
  }
}

/**
 * 一条 SQL 算完所有账户的余额。
 *
 * left join 的条件是「这个账户出现在流水的任一侧」——
 * 转出方看 account_id，转入方看 to_account_id，两者互斥（由 CHECK 保证），
 * 所以 case 里最多命中一个分支，不会重复计数。
 */
async function listAccounts(): Promise<AccountDto[]> {
  const rows = (await sql()`
    select
      a.id,
      a.name,
      a.kind,
      a.icon,
      a.initial_balance_cents,
      a.include_in_net_worth,
      a.sort_order,
      a.archived_at,
      a.initial_balance_cents + coalesce(sum(
        case
          when t.kind = 'income'   and t.account_id    = a.id then  t.amount_cents
          when t.kind = 'expense'  and t.account_id    = a.id then -t.amount_cents
          when t.kind = 'transfer' and t.to_account_id = a.id then  t.amount_cents
          when t.kind = 'transfer' and t.account_id    = a.id then -t.amount_cents
          else 0
        end
      ), 0) as balance_cents,
      count(t.id) as txn_count
    from accounts a
    left join transactions t on (t.account_id = a.id or t.to_account_id = a.id)
    group by a.id
    order by (a.archived_at is not null), a.sort_order, a.created_at
  `) as unknown as RawAccountRow[]

  return rows.map(toDto)
}

export default route({
  GET: async (_req, res) => {
    const list = await listAccounts()
    const netWorthCents = list
      .filter((a) => !a.archived && a.includeInNetWorth)
      .reduce((sum, a) => sum + a.balanceCents, 0)

    const payload: AccountsResponse = { accounts: list, netWorthCents }
    json(res, 200, payload)
  },

  POST: async (req, res) => {
    const input = parseBody(req, accountCreateSchema)

    // 新账户排在最后：比 max+10 而不是 count+1，删掉中间一个也不会导致重排
    const [maxRow] = (await sql()`
      select coalesce(max(sort_order), 0) as max_sort from accounts
    `) as unknown as Array<{ max_sort: number }>

    const [created] = await db()
      .insert(accounts)
      .values({
        name: input.name,
        kind: input.kind,
        icon: input.icon,
        initialBalanceCents: input.initialBalanceCents,
        includeInNetWorth: input.includeInNetWorth,
        sortOrder: Number(maxRow?.max_sort ?? 0) + 10,
      })
      .returning({ id: accounts.id })

    const list = await listAccounts()
    const created0 = list.find((a) => a.id === created?.id)
    json(res, 201, { account: created0 ?? null })
  },
})
