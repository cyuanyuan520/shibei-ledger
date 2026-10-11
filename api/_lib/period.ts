/**
 * 期间与日期。
 *
 * 全线用 'YYYY-MM-DD' 字符串，不用 Date 对象穿越边界。
 * 原因：Date 一旦序列化就带上时区，而记账日是「人所在时区的那一天」，
 * 不是某个时间点。字符串在传输、比较、SQL 里都保持同一含义，不会漂。
 */
import { ApiError } from './http.ts'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/

function isRealDate(value: string): boolean {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  if (m < 1 || m > 12 || d < 1) return false
  // 用 UTC 构造来取当月天数：只比较日期部分，不涉及时区
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return d <= lastDay
}

export function assertDateKey(value: string, field = '日期'): string {
  if (!DATE_RE.test(value) || !isRealDate(value)) {
    throw new ApiError(400, `${field} 必须是 YYYY-MM-DD 格式的有效日期`, 'invalid_date')
  }
  return value
}

export function assertMonthKey(value: string, field = '月份'): string {
  if (!MONTH_RE.test(value)) {
    throw new ApiError(400, `${field} 必须是 YYYY-MM 格式`, 'invalid_month')
  }
  const month = Number.parseInt(value.slice(5, 7), 10)
  if (month < 1 || month > 12) {
    throw new ApiError(400, `${field} 的月份必须在 01–12 之间`, 'invalid_month')
  }
  return value
}

/** 'YYYY-MM' → 该月首尾两天（含） */
export function monthRange(month: string): { from: string; to: string } {
  const year = Number.parseInt(month.slice(0, 4), 10)
  const m = Number.parseInt(month.slice(5, 7), 10)
  const from = new Date(Date.UTC(year, m - 1, 1)).toISOString().slice(0, 10)
  const to = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10)
  return { from, to }
}

/** 取该月 1 号，用于预算表的 period_month */
export function monthStart(month: string): string {
  return `${month}-01`
}

/**
 * 「今天」按配置的时区计算。
 *
 * 服务端跑在 UTC，而用户在东八区 —— 直接 new Date() 取日期，会在每天
 * 早上 8 点之前把「今天」算成昨天。客户端在写操作里总是显式传日期，
 * 这里只是给读接口一个缺省值。
 */
export function todayInAppTimeZone(timeZone: string): string {
  // en-CA 的短日期格式恰好就是 YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date())
}

/**
 * 「今天」取应用配置的时区。
 *
 * 包一层而不是让每个 handler 各写一遍 `process.env.APP_TIME_ZONE ?? 'Asia/Shanghai'`：
 * 默认值写四遍就有四个地方可能不一致，而这类不一致的表现是
 * 「周期记账在 23:00–24:00 之间生成到了第二天」——很难查，且只在特定时段发生。
 */
export function todayInAppZone(): string {
  return todayInAppTimeZone(process.env.APP_TIME_ZONE ?? 'Asia/Shanghai')
}

/**
 * 'YYYY-MM-DD' 的前一天。
 *
 * 用于把周期规则的水位线退回去：开始日期改早时，水位线要设成
 * 「新开始日期的前一天」，下一次补生成才会从新的起点重新枚举。
 */
export function previousDay(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

/**
 * 日均的**分母**。
 *
 * 当月按「已经过了几天」算，过去的月份按整月天数算。
 *
 * 8 月 3 号那天看到「日均 12 元」是没有意义的，看到「日均 340 元」才有用。
 *
 * ★ 这个函数必须只有一份。
 *   概览（`/api/summary`）与统计（`/api/stats`）都显示「日均支出」，
 *   而它们曾经各算各的：概览除「已过天数」、统计除「整月天数」。
 *   同一个 10 月，同一笔 31 元，两页给出的数字相差 2.6 倍，
 *   而两边的小票上都没写口径 —— 用户只能选择相信其中一个。
 */
export function elapsedDaysInMonth(month: string, today: string): number {
  if (month !== today.slice(0, 7)) {
    const year = Number.parseInt(month.slice(0, 4), 10)
    const monthPart = Number.parseInt(month.slice(5, 7), 10)
    return new Date(Date.UTC(year, monthPart, 0)).getUTCDate()
  }
  return Number(today.slice(8, 10))
}

/** 'YYYY-MM' → '八月' 之类的月份显示名（服务端只用于导出与日志） */
export function addMonths(month: string, delta: number): string {
  const year = Number.parseInt(month.slice(0, 4), 10)
  const m = Number.parseInt(month.slice(5, 7), 10)
  const total = year * 12 + (m - 1) + delta
  const nextYear = Math.floor(total / 12)
  const nextMonth = (total % 12) + 1
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`
}
