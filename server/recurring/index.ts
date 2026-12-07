/** 周期规则仅定义生成方式，停用或删除规则均保留已有账目。 */
import type { RecurringRuleDto, RecurringRulesResponse } from '../../shared/contracts.ts'
import { desc, eq, sql as raw } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { accounts, categories, recurringRules, transactions } from '../../db/schema.ts'
import { db } from '../_lib/db.ts'
import { todayInAppZone } from '../_lib/period.ts'
import { catchUpAfterRuleSave, nextOccurrenceAfter, type RecurringRuleShape } from '../_lib/recurring.ts'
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
    // 下一次日期由服务端统一计算。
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

    // 与流水共享输入校验，数据库约束提供最终保护。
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

    await catchUpAfterRuleSave(todayInAppZone())
    json(res, 201, { rule: created ? await loadRecurringRule(created.id, todayInAppZone()) : null })
  },
})

