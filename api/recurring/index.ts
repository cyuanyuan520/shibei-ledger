/**
 * /api/recurring —— 周期记账规则。
 *
 * 规则只是一个**模板**，它本身不是账。真正的账在补生成时才写进 `transactions`，
 * 并带上 `recurring_rule_id` 作为来源标记。这样做的直接后果是：
 * 删掉一条规则不会删掉它已经生成的历史账目（外键是 `on delete set null`）——
 * 那些是真实发生过的钱，规则下个月不适用了不代表上个月的房租没交。
 *
 * 界面上因此必须把「停用」与「删除」分开：
 *   停用 = 以后不再自动生成，历史保留（绝大多数情况想要的是这个）
 *   删除 = 连模板一起不要了，历史仍然保留
 */
import type { RecurringRuleDto, RecurringRulesResponse } from '../../shared/contracts.ts'
import { desc, eq, sql as raw } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { accounts, categories, recurringRules, transactions } from '../../db/schema.ts'
import { db } from '../_lib/db.ts'
import { todayInAppZone } from '../_lib/period.ts'
import { nextOccurrenceAfter, type RecurringRuleShape } from '../_lib/recurring.ts'
import { json, parseBody, route } from '../_lib/route.ts'
import { recurringCreateSchema } from '../_lib/validators.ts'

const fromAccount = alias(accounts, 'from_account')
const toAccount = alias(accounts, 'to_account')

const ruleColumns = {
  id: recurringRules.id,
  kind: recurringRules.kind,
  amountCents: recurringRules.amountCents,
  categoryId: recurringRules.categoryId,
  accountId: recurringRules.accountId,
  toAccountId: recurringRules.toAccountId,
  note: recurringRules.note,
  frequency: recurringRules.frequency,
  intervalCount: recurringRules.intervalCount,
  dayOfMonth: recurringRules.dayOfMonth,
  dayOfWeek: recurringRules.dayOfWeek,
  startsOn: recurringRules.startsOn,
  endsOn: recurringRules.endsOn,
  lastGeneratedOn: recurringRules.lastGeneratedOn,
  isActive: recurringRules.isActive,
  categoryName: categories.name,
  categoryIcon: categories.icon,
  accountName: fromAccount.name,
  toAccountName: toAccount.name,
  generatedCount: raw<string>`(select count(*) from ${transactions} where ${transactions.recurringRuleId} = ${recurringRules.id})`,
}

function baseRulesQuery() {
  return db()
    .select(ruleColumns)
    .from(recurringRules)
    .leftJoin(categories, eq(categories.id, recurringRules.categoryId))
    .leftJoin(fromAccount, eq(fromAccount.id, recurringRules.accountId))
    .leftJoin(toAccount, eq(toAccount.id, recurringRules.toAccountId))
}

type RuleRow = Awaited<ReturnType<typeof baseRulesQuery>>[number]

function toDto(row: RuleRow, today: string): RecurringRuleDto {
  const shape: RecurringRuleShape = {
    id: row.id,
    kind: row.kind,
    amountCents: row.amountCents,
    categoryId: row.categoryId,
    accountId: row.accountId,
    toAccountId: row.toAccountId,
    note: row.note,
    frequency: row.frequency,
    intervalCount: row.intervalCount,
    dayOfMonth: row.dayOfMonth,
    dayOfWeek: row.dayOfWeek,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    lastGeneratedOn: row.lastGeneratedOn,
    isActive: row.isActive,
  }

  return {
    ...shape,
    categoryName: row.categoryName,
    categoryIcon: row.categoryIcon,
    accountName: row.accountName,
    toAccountName: row.toAccountName,
    // 在服务端算，而不是让前端再实现一遍日期推算 ——
    // 两份实现迟早会不一致，而症状是「列表说下月 1 号，实际生成在 2 号」。
    nextOccurrence: nextOccurrenceAfter(shape, today),
    generatedCount: Number(row.generatedCount ?? 0),
  }
}

export async function loadRecurringRules(today: string): Promise<RecurringRuleDto[]> {
  const rows = await baseRulesQuery().orderBy(desc(recurringRules.isActive), desc(recurringRules.createdAt))
  return rows.map((row) => toDto(row, today))
}

export async function loadRecurringRule(id: string, today: string): Promise<RecurringRuleDto | null> {
  const rows = await baseRulesQuery().where(eq(recurringRules.id, id))
  const row = rows[0]
  return row ? toDto(row, today) : null
}

export default route({
  GET: async (_req, res) => {
    const today = todayInAppZone()
    const payload: RecurringRulesResponse = { rules: await loadRecurringRules(today) }
    json(res, 200, payload)
  },

  POST: async (req, res) => {
    const input = parseBody(req, recurringCreateSchema)

    // 与流水共享同一套形态校验（见 validators.ts 的 applyTxnShapeRules），
    // 所以这里直接落库；数据库的 CHECK 与复合外键是最后一道。
    const [created] = await db()
      .insert(recurringRules)
      .values({
        kind: input.kind,
        amountCents: input.amountCents,
        categoryId: input.categoryId ?? null,
        accountId: input.accountId ?? null,
        toAccountId: input.toAccountId ?? null,
        note: input.note,
        frequency: input.frequency,
        intervalCount: input.intervalCount,
        dayOfMonth: input.dayOfMonth ?? null,
        dayOfWeek: input.dayOfWeek ?? null,
        startsOn: input.startsOn,
        endsOn: input.endsOn ?? null,
      })
      .returning({ id: recurringRules.id })

    json(res, 201, { rule: created ? await loadRecurringRule(created.id, todayInAppZone()) : null })
  },
})

