/**
 * /api/accounts —— 账户列表与新建。
 *
 * 余额是推导出来的，不是存下来的。
 * 任何「余额缓存字段」迟早会和流水对不上，而对不上的账本比没有账本更糟 ——
 * 用户会开始怀疑每一笔数字。所以这里每次都由流水现算，靠
 * txn_account_idx 索引撑住性能（个人账簿的流水量级下，这条聚合是微秒级）。
 */
import type { AccountDto, AccountsResponse } from '../../shared/contracts.ts'
import { db, sql } from '../_lib/db.ts'
import { accountDtoFrom, loadAccount } from '../_lib/queries.ts'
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

/**
 * 账户行 → DTO 的映射器在 _lib/queries.ts（与 loadAccount 放在一起）：
 * 同一个形状要在「列表」与「写操作后回读」两处出现，
 * 各写一份的结果是三处慢慢长得不一样。
 */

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

  return rows.map(accountDtoFrom)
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

    // 只读回刚建的那一个，而不是把全部账户的余额再算一遍再 find。
    // 原先那种写法在账户变多以后会变成一次越来越慢的无用聚合，
    // 而它花掉的这段时间全在用户点完「添加」之后的等待里。
    json(res, 201, { account: created ? await loadAccount(created.id) : null })
  },
})
