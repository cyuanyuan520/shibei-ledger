/** 服务端请求校验，金额使用整数分且上限与前端一致。 */
import { z } from 'zod'
import {
  ACCOUNT_KINDS,
  AI_PROTOCOLS,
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

// 

/** 更新 schema 不复用带默认值的字段，防止缺失字段被默认值覆盖。 */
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
  balanceCents: accountInitialBalance.optional(),
  includeInNetWorth: accountIncludeInNetWorth.default(true),
})

/** 更新：没有任何默认值，字段缺席即不改动 */
export const accountUpdateSchema = z.object({
  name: accountName.optional(),
  kind: accountKind.optional(),
  icon: accountIcon.optional(),
  initialBalanceCents: accountInitialBalance.optional(),
  balanceCents: accountInitialBalance.optional(),
  includeInNetWorth: accountIncludeInNetWorth.optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
})

// 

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

// 

/** 校验收支与转账形态，数据库 CHECK 约束提供最终保护。 */
export const transactionCreateSchema = z
  .object({
    id: uuid.optional(),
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

export const ocrTransactionCreateSchema = z
  .object({
    id: uuid.optional(),
    ocrText: z.string().trim().max(20_000, 'OCR 文本过长').optional(),
    text: z.string().trim().max(20_000, 'OCR 文本过长').optional(),
    dryRun: z.boolean().default(false),
    occurredOn: dateKey.optional(),
    accountId: uuid.optional(),
    defaultAccountId: uuid.optional(),
  })
  .transform((value) => ({
    id: value.id,
    ocrText: (value.ocrText && value.ocrText.length > 0 ? value.ocrText : value.text ?? '').trim(),
    dryRun: value.dryRun,
    occurredOn: value.occurredOn,
    accountId: value.accountId,
    defaultAccountId: value.defaultAccountId,
  }))
  .refine((value) => value.ocrText.length > 0, {
    message: 'ocrText 不能为空',
    path: ['ocrText'],
  })

/** 更新备注不设置默认值，未传入时保留原内容。 */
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

// 
// 统计
// 

export const statsQuerySchema = z.object({
  month: monthKey.optional(),
  /** 趋势范围最多 12 个月，限制单次聚合的数据量。 */
  months: z.coerce.number().int().min(2).max(12).default(6),
})

// 
// 预算
// 

export const budgetUpsertSchema = z.object({
  month: monthKey,
  /** 不传或 null 就是总预算 */
  categoryId: uuid.nullish(),
  amountCents,
})

export const budgetQuerySchema = z.object({ month: monthKey.optional() })

// 
// 周期记账
// 

/** 流水与周期规则共享转账、分类及账户约束。 */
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

/** 月度须指定几号，周度须指定星期，提前给出字段错误。 */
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

/** 更新只校验请求可独立判定的字段，合并后的形态由数据库约束验证。 */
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

// 
// AI 渠道
// 

const aiProtocol = z.enum(AI_PROTOCOLS)

const aiBaseUrl = z
  .string()
  .trim()
  .min(1, 'Base URL 不能为空')
  .max(500, 'Base URL 过长')
  .refine((value) => {
    try {
      const parsed = new URL(value)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
      return false
    }
  }, 'Base URL 必须是合法的 http(s) 地址')
  .transform((value) => value.replace(/\/+$/, ''))

const aiApiKey = z.string().trim().min(1, 'API Key 不能为空').max(500, 'API Key 过长')
const aiModel = name(120, '模型名')

export const aiChannelCreateSchema = z.object({
  name: name(40, '渠道名'),
  protocol: aiProtocol,
  baseUrl: aiBaseUrl,
  apiKey: aiApiKey,
  model: aiModel,
  isActive: z.boolean().optional(),
})

export const aiChannelUpdateSchema = z.object({
  name: name(40, '渠道名').optional(),
  protocol: aiProtocol.optional(),
  baseUrl: aiBaseUrl.optional(),
  apiKey: aiApiKey.optional(),
  model: aiModel.optional(),
  isActive: z.boolean().optional(),
})

export const aiChannelTestSchema = z
  .object({
    channelId: uuid.optional(),
    protocol: aiProtocol.optional(),
    baseUrl: aiBaseUrl.optional(),
    apiKey: aiApiKey.optional(),
    model: aiModel.optional(),
    ocrText: z.string().trim().min(1, '测试文本不能为空').max(20_000, '测试文本过长'),
  })
  .superRefine((value, ctx) => {
    if (value.channelId) return
    if (!value.protocol) ctx.addIssue({ code: 'custom', message: '请选择协议', path: ['protocol'] })
    if (!value.baseUrl) ctx.addIssue({ code: 'custom', message: 'Base URL 不能为空', path: ['baseUrl'] })
    if (!value.apiKey) ctx.addIssue({ code: 'custom', message: 'API Key 不能为空', path: ['apiKey'] })
    if (!value.model) ctx.addIssue({ code: 'custom', message: '模型名不能为空', path: ['model'] })
  })

// 
// 导出
// 

export const exportQuerySchema = z
  .object({
    format: z.enum(['json', 'csv']).default('json'),
    from: dateKey.optional(),
    to: dateKey.optional(),
  })
  // 拒绝反向日期范围，避免误导性的空导出。
  .refine((v) => v.from === undefined || v.to === undefined || v.from <= v.to, {
    message: '开始日期不能晚于结束日期',
    path: ['from'],
  })

export type AccountCreateInput = z.infer<typeof accountCreateSchema>
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>
export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>
export type TransactionCreateInput = z.infer<typeof transactionCreateSchema>
export type OcrTransactionCreateInput = z.infer<typeof ocrTransactionCreateSchema>
export type TransactionUpdateInput = z.infer<typeof transactionUpdateSchema>
export type TransactionQueryInput = z.infer<typeof transactionQuerySchema>
export type SummaryQueryInput = z.infer<typeof summaryQuerySchema>
export type StatsQueryInput = z.infer<typeof statsQuerySchema>
export type BudgetUpsertInput = z.infer<typeof budgetUpsertSchema>
export type BudgetQueryInput = z.infer<typeof budgetQuerySchema>
export type RecurringCreateInput = z.infer<typeof recurringCreateSchema>
export type RecurringUpdateInput = z.infer<typeof recurringUpdateSchema>
export type ExportQueryInput = z.infer<typeof exportQuerySchema>
export type AiChannelCreateInput = z.infer<typeof aiChannelCreateSchema>
export type AiChannelUpdateInput = z.infer<typeof aiChannelUpdateSchema>
export type AiChannelTestInput = z.infer<typeof aiChannelTestSchema>

/** 为了在导出与预算接口里复用 */
export { amountCents, dateKey, monthKey, uuid }
export { RECURRENCE_FREQUENCIES }

/** 优先读取路径参数，防止查询参数覆盖 ID。 */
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
