/**
 * 日期与账簿抬头文案。
 * 账簿用中文数字记月份：八月，不是 8月。
 */

const CHINESE_MONTHS = [
  '一月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '十一月',
  '十二月',
] as const

const CHINESE_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const

/** 1 → "一月" */
export function monthName(month: number): string {
  return CHINESE_MONTHS[month - 1] ?? `${month}月`
}

/** 2026-08-14 → "八月" */
export function monthNameOf(date: Date): string {
  return monthName(date.getMonth() + 1)
}

/** 0（周日）→ "日" */
export function weekdayName(date: Date): string {
  return CHINESE_WEEKDAYS[date.getDay()] ?? ''
}

/** 账簿日期栏：14 号显示 "14"，1 号显示 "1"（不补零，账簿里不留无意义的零） */
export function dayOfMonth(date: Date): string {
  return String(date.getDate())
}

/** 本地时区的 YYYY-MM-DD。绝不用 toISOString()：它按 UTC 切日，会差一天。 */
export function toDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** "YYYY-MM" 形式的本月键 */
export function toMonthKey(date: Date): string {
  return toDateKey(date).slice(0, 7)
}

/** "2026-08" → "八月" */
export function monthKeyLabel(monthKey: string): string {
  const month = Number.parseInt(monthKey.slice(5, 7), 10)
  return Number.isFinite(month) ? monthName(month) : monthKey
}
