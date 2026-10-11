/**
 * 请求校验。
 *
 * 全部金额走「整数分」，且上限与前端输入侧一致（9 位整数，约 ¥999,999,999.99）。
 * 校验放在服务端而不是只靠前端：前端是 UX，服务端才是契约。
 */
import { z } from 'zod'
import {
  ACCOUNT_KINDS,
  CATEGORY_KINDS,
  RECURRENCE_FREQUENCIES,
  TRANSACTION_KINDS,
} from '../../shared/domain.ts'
import { ApiError, queryParam } from './http.ts'

/** 金额上限（分）：与 src/lib/money.ts 的 9 位整数输入上限对齐 */
export const MAX_AMOUNT_CENTS = 99_999_999_999

const amountCents = z
  .number()
  .int('金额必须是整数分')
  .positive('金额必须大于 0')
  .max(MAX_AMOUNT_CENTS, '金额超出可记录范围')

const name = (max: number, label: string) =>
  z.string().trim().min(1, `${label}不能为空`).max(max, `${label}过长`)

const noteField = z.string().trim().max(500, '备注过长')

const uuid = z.uuid('不是合法的 ID')

const dateKey = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期必须是 YYYY-MM-DD')
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number) as [number, number, number]
    return m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
  }, '日期不存在')

const monthKey = z
  .string()
  .regex(/^\d{4}-\d{2}$/, '月份必须是 YYYY-MM')
  .refine((value) => {
    const m = Number.parseInt(value.slice(5, 7), 10)
    return m >= 1 && m <= 12
  }, '月份必须在 01–12 之间')

// ---------------------------------------------------------------------------

/**
 * 字段定义抽出来复用，但**新建与更新两个 schema 各自显式书写**。
 *
 * 不能写成 `createSchema.partial()`：Zod v4 的 `.partial()` 只在外层套一个 optional，
 * 字段缺席时内层 `.default()` **仍会求值并注入值**。而处理函数用的是
 * 「非 undefined 即写入」的写法，于是 `PATCH { name: '现金2' }` 会静默把
 * 初始余额清成 0、图标复位成 'Wallet' —— 用户只是改个名，账本却开始说谎，
 * 而且响应是 { ok: true }，完全看不出来。
 */
const accountName = name(40, '账户名')
const accountKind = z.enum(ACCOUNT_KINDS)
const accountIcon = name(40, '图标名')
/** 允许负数：信用卡欠款就是负余额 */
const accountInitialBalance = z
  .number()
  .int('余额必须是整数分')
  .min(-MAX_AMOUNT_CENTS, '余额超出可记录范围')
  .max(MAX_AMOUNT_CENTS, '余额超出可记录范围')
const accountIncludeInNetWorth = z.boolean()

export const accountCreateSchema = z.object({
  name: accountName,
  kind: accountKind,
  icon: accountIcon.default('Wallet'),
  initialBalanceCents: accountInitialBalance.default(0),
  includeInNetWorth: accountIncludeInNetWorth.default(true),
})

/** 更新：没有任何默认值，字段缺席即不改动 */
export const accountUpdateSchema = z.object({
  name: accountName.optional(),
  kind: accountKind.optional(),
  icon: accountIcon.optional(),
  initialBalanceCents: accountInitialBalance.optional(),
  includeInNetWorth: accountIncludeInNetWorth.optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  archived: z.boolean().optional(),
})

// ---------------------------------------------------------------------------

export const categoryCreateSchema = z.object({
  name: name(20, '分类名'),
  kind: z.enum(CATEGORY_KINDS),
  parentId: uuid.nullish(),
  icon: name(40, '图标名').nullish(),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
})

export const categoryUpdateSchema = z.object({
  name: name(20, '分类名').optional(),
  icon: name(40, '图标名').nullish(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  archived: z.boolean().optional(),
})

// ---------------------------------------------------------------------------

/**
 * 流水。三种形态互斥，这里只做形状校验；「转账必须两个账户且互不相同」
 * 由数据库的 CHECK 约束兜底 —— 应用层校验给的是可读报错，
 * 数据库约束给的是「无论如何都不可能写进去」。
 */
export const transactionCreateSchema = z
  .object({
    kind: z.enum(TRANSACTION_KINDS),
    amountCents,
    occurredOn: dateKey,
    categoryId: uuid.nullish(),
    accountId: uuid.nullish(),
    toAccountId: uuid.nullish(),
    note: noteField.default(''),
  })
  .refine(
    (v) => v.kind === 'transfer' || v.toAccountId === null || v.toAccountId === undefined,
    { message: '只有转账才能指定转入账户', path: ['toAccountId'] },
  )
  .refine((v) => v.kind !== 'transfer' || (v.toAccountId && v.categoryId == null), {
    message: '转账不能有分类，且必须指定转入账户',
    path: ['toAccountId'],
  })
  .refine((v) => v.kind !== 'transfer' || (v.accountId && v.accountId !== v.toAccountId), {
    message: '转账的转出与转入账户必须是两个不同的账户',
    path: ['accountId'],
  })

/**
 * 更新：`note` 必须用不带 default 的版本。
 * 写 `note.optional()`（而 note 自带 default('')）会让「只改金额」的请求
 * 顺手把备注抹成空串 —— 响应还是 200，用户下次看到时已经在别的地方了。
 */
export const transactionUpdateSchema = z.object({
  amountCents: amountCents.optional(),
  occurredOn: dateKey.optional(),
  categoryId: uuid.nullish(),
  accountId: uuid.nullish(),
  toAccountId: uuid.nullish(),
  note: noteField.optional(),
})

export const transactionQuerySchema = z
  .object({
    month: monthKey.optional(),
    from: dateKey.optional(),
    to: dateKey.optional(),
    categoryId: uuid.optional(),
    accountId: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(1000).default(500),
  })
  .refine((v) => v.month === undefined || (v.from === undefined && v.to === undefined), {
    message: 'month 与 from/to 只能选一种',
  })
  .refine((v) => (v.from === undefined) === (v.to === undefined), {
    message: 'from 与 to 必须成对出现',
  })

export const summaryQuerySchema = z.object({
  month: monthKey.optional(),
  recent: z.coerce.number().int().min(0).max(50).default(0),
})

// ---------------------------------------------------------------------------
// 统计
// ---------------------------------------------------------------------------

export const statsQuerySchema = z.object({
  month: monthKey.optional(),
  /** 趋势窗口：以 month 结尾的最近几个月 */
  /**
   * 趋势窗口：以 month 结尾的最近几个月。
   *
   * 上限 12 而不是 24：统计接口把整个窗口的数据一次读回来再在 JS 里聚合
   * （为的是让同一屏上的数字来自同一个快照，见 api/stats.ts），
   * 所以窗口越大，一次响应的行数越多。12 个月已覆盖「看一年走势」这个真实需求。
   */
  months: z.coerce.number().int().min(2).max(12).default(6),
})

// ---------------------------------------------------------------------------
// 预算
// ---------------------------------------------------------------------------

export const budgetUpsertSchema = z.object({
  month: monthKey,
  /** 不传或 null 就是总预算 */
  categoryId: uuid.nullish(),
  amountCents,
})

export const budgetQuerySchema = z.object({ month: monthKey.optional() })

// ---------------------------------------------------------------------------
// 周期记账
// ---------------------------------------------------------------------------

/**
 * 规则与流水共享一套形态约束（转账不能有分类、必须两个不同账户）。
 * 抽成函数而不是复制一份：这三条规则两处必须完全一致，
 * 否则就会出现「流水拦得住、规则拦不住」——而规则会在未来的某一天
 * 静默生成一批数据库拒收的账，整批回滚，那条规则就永久生成不出来。
 */
function applyTxnShapeRules<T extends z.ZodTypeAny>(schema: T): T {
  return schema
    .refine((v: any) => v.kind === 'transfer' || v.toAccountId == null, {
      message: '只有转账才能指定转入账户',
      path: ['toAccountId'],
    })
    .refine((v: any) => v.kind !== 'transfer' || (v.toAccountId != null && v.categoryId == null), {
      message: '转账不能有分类，且必须指定转入账户',
      path: ['toAccountId'],
    })
    .refine((v: any) => v.kind !== 'transfer' || (v.accountId != null && v.accountId !== v.toAccountId), {
      message: '转账的转出与转入账户必须是两个不同的账户',
      path: ['accountId'],
    }) as unknown as T
}

const frequency = z.enum(RECURRENCE_FREQUENCIES)
const dayOfMonth = z.number().int().min(1).max(31)
const dayOfWeek = z.number().int().min(0).max(6)

/**
 * 「每月需要几号」「每周需要星期几」在应用层就要报出来。
 * 数据库上有等价的 CHECK 约束兜底，但那里的报错是一句 SQLSTATE，
 * 用户看不懂，也没法知道该改哪个字段。
 */
const scheduleRefine = [
  (v: { frequency?: string; dayOfMonth?: number | null }, ctx: z.RefinementCtx) => {
    if (v.frequency === 'monthly' && v.dayOfMonth == null) {
      ctx.addIssue({ code: 'custom', message: '每月重复需要选择几号', path: ['dayOfMonth'] })
    }
  },
  (v: { frequency?: string; dayOfWeek?: number | null }, ctx: z.RefinementCtx) => {
    if (v.frequency === 'weekly' && v.dayOfWeek == null) {
      ctx.addIssue({ code: 'custom', message: '每周重复需要选择星期几', path: ['dayOfWeek'] })
    }
  },
  (v: { startsOn?: string; endsOn?: string | null }, ctx: z.RefinementCtx) => {
    if (v.startsOn != null && v.endsOn != null && v.endsOn < v.startsOn) {
      ctx.addIssue({ code: 'custom', message: '结束日期不能早于开始日期', path: ['endsOn'] })
    }
  },
]

export const recurringCreateSchema = applyTxnShapeRules(
  z
    .object({
      kind: z.enum(TRANSACTION_KINDS),
      amountCents,
      categoryId: uuid.nullish(),
      accountId: uuid.nullish(),
      toAccountId: uuid.nullish(),
      note: noteField.default(''),
      frequency,
      intervalCount: z.number().int().min(1).max(365).default(1),
      dayOfMonth: dayOfMonth.nullish(),
      dayOfWeek: dayOfWeek.nullish(),
      startsOn: dateKey,
      endsOn: dateKey.nullish(),
    })
    .superRefine((v, ctx) => {
      for (const rule of scheduleRefine) rule(v, ctx)
    }),
)

/**
 * 更新时 `frequency` 可以单独改，所以「每月要几号」不能只依赖输入里的 frequency ——
 * 库里已有的频率也算数。
 * 与其在这里做半套校验（半套比没有更糟：它会给出「已通过」的错觉），
 * 不如只校验**输入自身能判定**的那部分，剩下的交给数据库 CHECK 兜底。
 */
/**
 * 更新时**不能**复用那一组形态校验。
 *
 * 那三条规则都以 `kind` 为条件（「只有转账才能指定转入账户」），
 * 而 kind 不在更新的字段里 —— 更新一条已有的转账规则时 `v.kind` 是 undefined，
 * `undefined === 'transfer'` 为 false，于是「不得指定转入账户」这条会被当成不满足，
 * 一个只是想改金额的请求会报 400 说「只有转账才能指定转入账户」。
 *
 * 而把 kind 加进可更新字段也解决不了：改 kind 必须同时改分类与账户，
 * 那是「重新建一条规则」而不是「改一条」。所以这里只校验输入自身能判定的部分，
 * 合并后的形态交给数据库的 CHECK 与复合外键兜底，
 * 并把它们的报错翻成可读的 400（见 [id].ts）。
 */
export const recurringUpdateSchema = z
  .object({
    amountCents: amountCents.optional(),
    categoryId: uuid.nullish(),
    accountId: uuid.nullish(),
    toAccountId: uuid.nullish(),
    note: noteField.optional(),
    frequency: frequency.optional(),
    intervalCount: z.number().int().min(1).max(365).optional(),
    dayOfMonth: dayOfMonth.nullish(),
    dayOfWeek: dayOfWeek.nullish(),
    startsOn: dateKey.optional(),
    endsOn: dateKey.nullish(),
    isActive: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    // 只查那一条无需知道库内状态就能判定的：起止顺序
    if (v.startsOn != null && v.endsOn != null && v.endsOn < v.startsOn) {
      ctx.addIssue({ code: 'custom', message: '结束日期不能早于开始日期', path: ['endsOn'] })
    }
  })

// ---------------------------------------------------------------------------
// 导出
// ---------------------------------------------------------------------------

export const exportQuerySchema = z
  .object({
    format: z.enum(['json', 'csv']).default('json'),
    from: dateKey.optional(),
    to: dateKey.optional(),
  })
  // from > to 时静默返回 0 行是个很难发现的错：用户看到「导出成功」
  // 与一个只有表头的文件，而原因是一个他以为无关的顺序问题。
  .refine((v) => v.from === undefined || v.to === undefined || v.from <= v.to, {
    message: '开始日期不能晚于结束日期',
    path: ['from'],
  })

export type AccountCreateInput = z.infer<typeof accountCreateSchema>
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>
export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>
export type TransactionCreateInput = z.infer<typeof transactionCreateSchema>
export type TransactionUpdateInput = z.infer<typeof transactionUpdateSchema>
export type TransactionQueryInput = z.infer<typeof transactionQuerySchema>
export type SummaryQueryInput = z.infer<typeof summaryQuerySchema>
export type StatsQueryInput = z.infer<typeof statsQuerySchema>
export type BudgetUpsertInput = z.infer<typeof budgetUpsertSchema>
export type BudgetQueryInput = z.infer<typeof budgetQuerySchema>
export type RecurringCreateInput = z.infer<typeof recurringCreateSchema>
export type RecurringUpdateInput = z.infer<typeof recurringUpdateSchema>
export type ExportQueryInput = z.infer<typeof exportQuerySchema>

/** 为了在导出与预算接口里复用 */
export { amountCents, dateKey, monthKey, uuid }
export { RECURRENCE_FREQUENCIES }

/**
 * 从路径参数里取出并校验 ID。
 * 优先读 req.params（运行时单独注入），只有缺失时才回退到 query ——
 * 否则 ?id= 能顶掉路径里的 id，而两家运行时的优先级并不一致。
 */
export function pathId(req: {
  params?: Record<string, string | undefined>
  query?: Record<string, string | string[] | undefined>
}): string {
  const parsed = uuid.safeParse(queryParam(req, 'id'))
  if (!parsed.success) {
    throw new ApiError(400, '路径里的 ID 不是合法的 UUID', 'invalid_id')
  }
  return parsed.data
}
