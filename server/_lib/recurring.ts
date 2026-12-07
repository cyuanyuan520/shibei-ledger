/** 定时任务补记到期账目；唯一索引防重，生成进度仅用于跳过已处理日期。 */
import { and, eq, lte, or, isNull, sql as raw } from 'drizzle-orm'
import { recurringRules, transactions } from '../../db/schema.ts'
import type { RecurrenceFrequency, TransactionKind } from '../../shared/domain.ts'
import { db } from './db.ts'
import { previousDay } from './period.ts'

const DAY_MS = 86_400_000

/** 每次请求共享写入额度，未处理部分留待后续请求。 */
const MAX_ROWS_PER_RUN = 800

// 
// 日期运算
// 

/** 日期转换为 UTC 整数天数，仅用于不受运行时区影响的计算。 */
function toOrdinal(dateKey: string): number {
  const year = Number(dateKey.slice(0, 4))
  const month = Number(dateKey.slice(5, 7))
  const day = Number(dateKey.slice(8, 10))
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS)
}

function fromOrdinal(ordinal: number): string {
  return new Date(ordinal * DAY_MS).toISOString().slice(0, 10)
}

/** 星期几，0 = 周日。1970-01-01 是周四，所以偏移 4。 */
function weekdayOf(ordinal: number): number {
  return (((ordinal + 4) % 7) + 7) % 7
}

function daysInMonth(year: number, month: number): number {
  // 下个月的第 0 天 = 这个月的最后一天
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export interface RecurringRuleShape {
  id: string
  kind: TransactionKind
  amountCents: number
  categoryId: string | null
  accountId: string | null
  toAccountId: string | null
  note: string
  frequency: RecurrenceFrequency
  intervalCount: number
  dayOfMonth: number | null
  dayOfWeek: number | null
  startsOn: string
  endsOn: string | null
  lastGeneratedOn: string | null
  isActive: boolean
}

/** 从规则开始日期推算发生日，缺失日期取月末，避免逐月累加导致漂移。 */
export function occurrences(rule: RecurringRuleShape, through: string): string[] {
  
  // 发生日不得晚于结束日期，不依赖调用方限制。
  const limit = rule.endsOn != null && rule.endsOn < through ? rule.endsOn : through

  const end = toOrdinal(limit)
  const start = toOrdinal(rule.startsOn)
  const n = Math.max(1, rule.intervalCount)
  const out: string[] = []

  if (end < start) return out

  switch (rule.frequency) {
    case 'daily': {
      for (let ordinal = start; ordinal <= end; ordinal += n) out.push(fromOrdinal(ordinal))
      break
    }

    case 'weekly': {
      // 周期从开始日期当天或之后的首个指定星期起算。
      const target = rule.dayOfWeek ?? weekdayOf(start)
      const anchor = start + ((target - weekdayOf(start) + 7) % 7)
      for (let ordinal = anchor; ordinal <= end; ordinal += n * 7) out.push(fromOrdinal(ordinal))
      break
    }

    case 'monthly': {
      const day = rule.dayOfMonth ?? Number(rule.startsOn.slice(8, 10))
      let year = Number(rule.startsOn.slice(0, 4))
      let month = Number(rule.startsOn.slice(5, 7))

      for (;;) {
        // 当月无指定日期时取月末，不改变后续月份的原定日期。
        const clamped = `${year}-${pad2(month)}-${pad2(Math.min(day, daysInMonth(year, month)))}`
        const ordinal = toOrdinal(clamped)
        if (ordinal > end) break
        // 规则创建之前的月份不算：10 月 15 日建的「每月 1 号」，不应补出 10 月 1 日
        if (ordinal >= start) out.push(clamped)

        month += n
        while (month > 12) {
          month -= 12
          year += 1
        }
      }
      break
    }

    case 'yearly': {
      const month = Number(rule.startsOn.slice(5, 7))
      // 年度规则按 startsOn 的月日计算，忽略 dayOfMonth。
      const day = Number(rule.startsOn.slice(8, 10))

      for (let year = Number(rule.startsOn.slice(0, 4)); ; year += n) {
        // 2 月 29 日的年度规则在平年落到 2 月 28 日
        const clamped = `${year}-${pad2(month)}-${pad2(Math.min(day, daysInMonth(year, month)))}`
        const ordinal = toOrdinal(clamped)
        if (ordinal > end) break
        if (ordinal >= start) out.push(clamped)
      }
      break
    }
  }

  return out
}

// 
// 计划
// 

export interface CatchUpPlan {
  rule: RecurringRuleShape
  /** 本次要写入的日期（已按本次请求的剩余额度切过） */
  dates: string[]
  /** 尚待生成的总笔数，不受本次额度限制。 */
  total: number
  /** 处理完之后水位线应该推到哪里 */
  watermark: string
  /** 这条规则的 endsOn 已经过完，应当停用 */
  finished: boolean
}

/** 计算发生日、生成进度与停用状态；已处理到目标日期时返回 null。 */
export function planFor(rule: RecurringRuleShape, today: string, capacity = MAX_ROWS_PER_RUN): CatchUpPlan | null {
  // 上限：endsOn 之后不该再生成任何东西，所以水位线的天花板是 min(today, endsOn)。
  const ceiling = rule.endsOn != null && rule.endsOn < today ? rule.endsOn : today

  if (rule.startsOn > ceiling) return null
  if (rule.lastGeneratedOn != null && rule.lastGeneratedOn >= ceiling) return null

  const all = occurrences(rule, ceiling)
  const fresh = rule.lastGeneratedOn != null ? all.filter((d) => d > rule.lastGeneratedOn!) : all
  const dates = capacity > 0 ? fresh.slice(0, capacity) : []

  // 无写入日期时保持原进度，避免将 undefined 写入数据库。
  const complete = dates.length === fresh.length
  const watermark = complete
    ? ceiling
    : (dates[dates.length - 1] ?? rule.lastGeneratedOn ?? previousDay(rule.startsOn))

  return {
    rule,
    dates,
    total: fresh.length,
    watermark,
    finished: rule.endsOn != null && rule.endsOn <= today && complete,
  }
}
// 
// 执行
// 

/** 判断截至今天是否仍有规则待处理。 */
export async function hasPendingRules(today: string): Promise<boolean> {
  const rows = await db()
    .select({ id: recurringRules.id })
    .from(recurringRules)
    .where(
      and(
        eq(recurringRules.isActive, true),
        lte(recurringRules.startsOn, today),
        or(isNull(recurringRules.lastGeneratedOn), raw`${recurringRules.lastGeneratedOn} < ${today}`),
      ),
    )
    .limit(1)

  return rows.length > 0
}

async function loadActiveRules(): Promise<RecurringRuleShape[]> {
  return await db()
    .select({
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
    })
    .from(recurringRules)
    .where(eq(recurringRules.isActive, true))
}

export interface CatchUpResult {
  /** 本轮处理了几条规则 */
  rules: number
  /** 本轮新建了几笔流水 */
  created: number
  /** 仍有待补记账目时为 true，调用方可继续请求。 */
  pending: boolean
}

/** 规则保存后立即补一次，兑现「保存后约补记 N 笔」；失败只记日志，不影响保存结果。 */
export async function catchUpAfterRuleSave(today: string): Promise<void> {
  try {
    const result = await runCatchUp(today)
    if (result.created > 0) console.info('[recurring:after-save]', result)
  } catch (err) {
    console.error('[recurring:after-save]', err)
  }
}

/** 补记到期账目，流水与生成进度在同一 batch 中原子提交。 */
export async function runCatchUp(today: string): Promise<CatchUpResult> {
  const rules = await loadActiveRules()

  const plans: CatchUpPlan[] = []
  let capacity = MAX_ROWS_PER_RUN
  let visited = 0

  for (const rule of rules) {
    // 写入额度耗尽后停止规划，控制请求执行时间。
    if (capacity <= 0) break

    visited += 1
    const plan = planFor(rule, today, capacity)
    if (plan === null) continue

    plans.push(plan)
    capacity -= plan.dates.length
  }

  // 被截断，或者还有规则没轮到 —— 两种都要再跑一轮
  const pending = visited < rules.length || plans.some((plan) => plan.dates.length < plan.total)

  if (plans.length === 0) return { rules: 0, created: 0, pending }

  const statements = []
  let created = 0

  for (const plan of plans) {
    for (const occurredOn of plan.dates) {
      statements.push(
        db()
          .insert(transactions)
          .values({
            kind: plan.rule.kind,
            amountCents: plan.rule.amountCents,
            occurredOn,
            categoryId: plan.rule.categoryId,
            accountId: plan.rule.accountId,
            toAccountId: plan.rule.toAccountId,
            note: plan.rule.note,
            recurringRuleId: plan.rule.id,
          })
          // 唯一索引保证并发与重试不会重复写入。
          .onConflictDoNothing(),
      )
      created += 1
    }

    // 流水与进度须在同一批次提交。
    statements.push(
      db()
        .update(recurringRules)
        .set({
          lastGeneratedOn: plan.watermark,
          ...(plan.finished ? { isActive: false } : {}),
          updatedAt: new Date(),
        })
        .where(eq(recurringRules.id, plan.rule.id)),
    )
  }

  // drizzle 的 batch 签名要求非空元组，而这里的长度是运行期才知道的。
  await db().batch(statements as [(typeof statements)[number], ...typeof statements])

  return { rules: plans.length, created, pending }
}

/** 复用发生日算法计算下次日期，无后续日期时返回 null。 */
export function nextOccurrenceAfter(rule: RecurringRuleShape, today: string): string | null {
  if (rule.endsOn != null && rule.endsOn < today) return null
  if (!rule.isActive) return null

  // 往前看一年多一点，足够覆盖最稀的频率（yearly）与闰年
  const horizon = fromOrdinal(toOrdinal(today) + 400)
  const limit = rule.endsOn != null && rule.endsOn < horizon ? rule.endsOn : horizon

  return occurrences(rule, limit).find((date) => date > today) ?? null
}
