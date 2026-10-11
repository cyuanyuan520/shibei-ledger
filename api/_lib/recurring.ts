/**
 * 周期记账的惰性补生成。
 *
 * ── 为什么是惰性 ──
 *
 * 部署在 Vercel 上，没有常驻进程也没有 Cron（免费额度里 Cron 是每日一次，
 * 而且会为「用户根本没打开应用的那一天」白烧一次冷启动）。
 * 所以改成：应用打开时补一次。没打开的月份本来也不需要那天有账 ——
 * 等下次打开时一次补齐，结果完全一样。
 *
 * ── 幂等靠什么 ──
 *
 * 靠数据库，不靠这段代码。`transactions` 上有一条部分唯一索引
 * `txn_recurring_unique (recurring_rule_id, occurred_on)`，
 * 所以即使两个标签页同时补生成、或者补生成因为网络重试跑了两次，
 * 也不会出现重复账目。这里所有 insert 都带 `onConflictDoNothing`，
 * 把「已经存在」当正常情况而不是错误。
 *
 * ── 水位线为什么只能单调前进 ──
 *
 * `last_generated_on` 是**已处理到哪一天**，不是「上次生成的那笔是哪天」。
 * 它只用于跳过重算，绝不用于推算下一次的日期 ——
 * 见 `occurrences()` 里那段关于 2 月 28 日的说明。
 */
import { and, eq, lte, or, isNull, sql as raw } from 'drizzle-orm'
import { recurringRules, transactions } from '../../db/schema.ts'
import type { RecurrenceFrequency, TransactionKind } from '../../shared/domain.ts'
import { db } from './db.ts'

const DAY_MS = 86_400_000

/**
 * 单次请求最多补生成多少笔。
 *
 * 存在的理由是「用户一年没打开过应用，而规则是每天一次」这种情形：
 * 不加限制就是一个 365 行的 insert，而 neon-http 的整批是一条 HTTP 请求，
 * 行数越多越容易撞上请求体上限。
 *
 * 截断是安全的 —— 水位线会停在确实写进去的最后一天，
 * 下次打开接着补。（水位线推到底就等于永久丢掉那批账。）
 */
const MAX_PER_RUN = 400

// ---------------------------------------------------------------------------
// 日期运算
// ---------------------------------------------------------------------------

/**
 * 'YYYY-MM-DD' → 1970-01-01 起的天数。
 *
 * 全程走整数，不产生 Date 对象在业务层流动：Date 一旦序列化就带时区，
 * 而记账日是「人所在时区的那一天」，不是某个时间点。
 * 这里只用 Date.UTC 做一次纯算术，结果与运行环境的时区无关。
 */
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

/**
 * 一条规则从 `startsOn` 到 `through`（含）的全部应发生日。
 *
 * ★ 每一条分支都从**规则本身的锚点**往前推，而不是从「上一次生成的那天」往后推。
 *
 *   这是整段代码里最容易写错、也最难在测试里发现的地方。
 *   如果 monthly 写成「上次是 1 月 31 日 → 下次加一个月」，那么：
 *
 *     1 月 31 日 →（加一月）2 月 31 日 → 截断成 2 月 28 日
 *     2 月 28 日 →（加一月）3 月 28 日   ← 已经漂了，应该是 3 月 31 日
 *     3 月 28 日 →（加一月）4 月 28 日   ← 越漂越远
 *
 *   而且它漂得很安静：日期看起来都「合理」，只是全部错了。
 *   从锚点（`startsOn` 的月份）按 n 个月递增就没有这个问题 ——
 *   每个月独立地做一次「取该月第 dayOfMonth 天，没有就取月末」。
 */
export function occurrences(rule: RecurringRuleShape, through: string): string[] {
  
  // ★ endsOn 在这里再兜一次，即使调用方忘了把 through 收敛到 endsOn 也不会越过它。
  //
  // 现在 planFor 与 nextOccurrenceAfter 都自己取了 min(through, endsOn)，
  // 所以这一行看起来是多余的。留着是因为它挡的是一种**静默**的错：
  // 漏了它的调用方会正常返回、正常写库，只是账目落在用户明确说了「不要了」
  // 的那段时间里。而那个调用方可能是几个月后写的另一个功能。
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
      // 锚点 = startsOn 当天或之后第一个「星期 dayOfWeek」。
      // 不要求 startsOn 当天就是那一个星期几 —— 用户选「每周三」时，
      // 今天是周一时他期望的是这周三，不是下周三。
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
        // 「没有这一天就取当月最后一天」—— 每月 31 号的规则在 2 月落在 28/29 日。
        // 这是账目上可以接受的近似（房租就是这一天），而漂移是不可接受的。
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
      const day = rule.dayOfMonth ?? Number(rule.startsOn.slice(8, 10))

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

// ---------------------------------------------------------------------------
// 计划
// ---------------------------------------------------------------------------

export interface CatchUpPlan {
  rule: RecurringRuleShape
  dates: string[]
  /** 处理完之后水位线应该推到哪里 */
  watermark: string
  /** 这条规则的 `endsOn` 已经过完，应当停用 */
  finished: boolean
}

/**
 * 把一条规则算成「要写哪几天、水位线推到哪、要不要停用」。
 *
 * 返回 null 表示今天已经处理过了（水位线已经到顶），跳过。
 */
export function planFor(rule: RecurringRuleShape, today: string): CatchUpPlan | null {
  // 上限：endsOn 之后不该再生成任何东西，所以水位线的天花板是 min(today, endsOn)。
  const ceiling = rule.endsOn != null && rule.endsOn < today ? rule.endsOn : today

  if (rule.startsOn > ceiling) return null
  if (rule.lastGeneratedOn != null && rule.lastGeneratedOn >= ceiling) return null

  const all = occurrences(rule, ceiling)
  const fresh = rule.lastGeneratedOn != null ? all.filter((d) => d > rule.lastGeneratedOn!) : all
  const dates = fresh.slice(0, MAX_PER_RUN)

  // 被上限截断时，水位线只能停在**确实写进去的最后一天**。
  // 推到 ceiling 就等于把没写进去的那批账永久丢掉 —— 而且不留痕迹。
  const complete = dates.length === fresh.length
  const watermark = complete ? ceiling : dates[dates.length - 1]!

  return {
    rule,
    dates,
    watermark,
    finished: rule.endsOn != null && rule.endsOn <= today && complete,
  }
}

// ---------------------------------------------------------------------------
// 执行
// ---------------------------------------------------------------------------

/** 今天是否还有规则要处理。给 session 接口用，让前端决定要不要发那次补生成请求。 */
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
  /** 处理了几条规则 */
  rules: number
  /** 新建了几笔流水 */
  created: number
}

/**
 * 把今天之前（含今天）所有该发生的账补出来。
 *
 * 两次数据库往返封顶：一次读规则，一次原子提交。
 * 提交用 `db.batch` 而不是逐条 await —— neon-http 驱动不支持 `db.transaction()`，
 * 而 batch 在单次 HTTP 请求内原子执行：要么全部写入，要么一条都不写。
 * 这一点是必需的：如果流水写进去了而水位线没推进，下次会重复写；
 * 反过来水位线推进了而流水没写进去，那些账就永久丢了。
 */
export async function runCatchUp(today: string): Promise<CatchUpResult> {
  const rules = await loadActiveRules()

  const plans: CatchUpPlan[] = []
  for (const rule of rules) {
    const plan = planFor(rule, today)
    if (plan != null) plans.push(plan)
  }

  if (plans.length === 0) return { rules: 0, created: 0 }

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
          // 「已经有了」是正常情况而不是错误（并发、重试、或手工记过同一天）。
          // 唯一索引 txn_recurring_unique 保证这里不会插入第二笔。
          .onConflictDoNothing(),
      )
      created += 1
    }

    // ★ 水位线必须与流水在同一个 batch 里。分开写就会出现「账写了但水位线没动」
    //   的窗口，而那个窗口里每次打开应用都会重跑一遍。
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

  return { rules: plans.length, created }
}

/**
 * 下一次会在哪一天发生。返回 null 表示不会再有下一次。
 *
 * 在服务端算而不是让前端算：日期推算的规则只有 `occurrences()` 这一份。
 * 前端再实现一遍的结果一定是两边慢慢长得不一样，
 * 而症状是「列表说下月 1 号，实际生成在 2 号」这种极难排查的不一致。
 */
export function nextOccurrenceAfter(rule: RecurringRuleShape, today: string): string | null {
  if (rule.endsOn != null && rule.endsOn < today) return null
  if (!rule.isActive) return null

  // 往前看一年多一点，足够覆盖最稀的频率（yearly）与闰年
  const horizon = fromOrdinal(toOrdinal(today) + 400)
  const limit = rule.endsOn != null && rule.endsOn < horizon ? rule.endsOn : horizon

  return occurrences(rule, limit).find((date) => date > today) ?? null
}
