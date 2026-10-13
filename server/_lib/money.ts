/** 统一将数据库 bigint 与 numeric 金额转换为安全整数分。 */
import { ApiError } from './http.ts'

/** JS 安全整数上限对应的金额：约 9007 万亿元，远超个人记账的任何可能 */
export function toCents(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new ApiError(500, '金额不是有限数值', 'amount_invalid')
    }
    return Math.round(value)
  }

  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10)
    if (!Number.isSafeInteger(parsed)) {
      throw new ApiError(
        500,
        `金额超出安全整数范围（${value.slice(0, 24)}）。这通常意味着数据库里出现了异常值。`,
        'amount_overflow',
      )
    }
    return parsed
  }

  if (value === null || value === undefined) return 0

  throw new ApiError(500, '金额字段类型异常', 'amount_invalid')
}
