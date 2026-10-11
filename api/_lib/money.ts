/**
 * 整数分的安全边界。
 *
 * Postgres 的 bigint 经由驱动返回时是**字符串**（避免超出 JS 精度），
 * 而 sum() 返回的 numeric 同样是字符串。走 Drizzle 的类型化查询时
 * `bigint(..., { mode: 'number' })` 会替我们转换，但手写聚合 SQL 不会。
 *
 * 所以整个项目只有这一个地方处理「字符串金额」这件事 —— 把它关在这里，
 * 而不是让每个调用点各自 Number() 一下（那迟早会漏掉一处，然后某一笔金额
 * 悄悄变成 NaN 或字符串拼接）。
 */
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
