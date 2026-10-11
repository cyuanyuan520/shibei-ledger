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

export type AccountCreateInput = z.infer<typeof accountCreateSchema>
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>
export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>
export type TransactionCreateInput = z.infer<typeof transactionCreateSchema>
export type TransactionUpdateInput = z.infer<typeof transactionUpdateSchema>
export type TransactionQueryInput = z.infer<typeof transactionQuerySchema>
export type SummaryQueryInput = z.infer<typeof summaryQuerySchema>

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
