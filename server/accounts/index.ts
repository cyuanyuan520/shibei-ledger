/** 账户列表与新建。余额由初始余额加流水影响实时计算。 */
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
  balance_adjustment_cents: string | number
  balance_cents: string | number | null
  include_in_net_worth: boolean
  sort_order: number
  txn_count: string | number
}

/** 列表与写入回读复用账户 DTO 映射。 */

/** 单次查询汇总所有账户余额，转出与转入方向互斥，不重复计数。 */
async function listAccounts(): Promise<AccountDto[]> {
  const rows = (await sql()`
    select
      a.id,
      a.name,
      a.kind,
      a.icon,
      a.initial_balance_cents,
      a.balance_adjustment_cents,
      a.include_in_net_worth,
      a.sort_order,
      a.initial_balance_cents + a.balance_adjustment_cents + coalesce(sum(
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
    order by a.sort_order, a.created_at
  `) as unknown as RawAccountRow[]

  return rows.map(accountDtoFrom)
}

export default route({
  GET: async (_req, res) => {
    const list = await listAccounts()
    const netWorthCents = list
      .filter((a) => a.includeInNetWorth)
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
        initialBalanceCents: input.balanceCents ?? input.initialBalanceCents,
        includeInNetWorth: input.includeInNetWorth,
        sortOrder: Number(maxRow?.max_sort ?? 0) + 10,
      })
      .returning({ id: accounts.id })

    // 仅回读新建账户，避免重新聚合全部账户。
    json(res, 201, { account: created ? await loadAccount(created.id) : null })
  },
})
