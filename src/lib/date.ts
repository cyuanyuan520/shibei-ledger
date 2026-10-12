/**
 * 日期与账簿抬头文案。
 * 账簿用中文数字记月份：八月，不是 8月。
 *
 * 纯日期的数学一律交给 @internationalized/date 的 CalendarDate ——
 * 它没有时区、没有「时刻」的概念，正好是记账需要的语义。
 * `new Date('2026-08-14')` 会按 UTC 解释纯日期串，在 UTC-5 的机器上
 * 会变成 13 日，而这类错误只在跨时区部署时才暴露。
 */
import { getLocalTimeZone, parseDate, today, type CalendarDate } from '@internationalized/date'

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

/**
 * 'YYYY-MM' → '2026 年 10 月'
 *
 * 收字符串而不是 Date：月份键在全项目里都是 'YYYY-MM' 字符串，
 * 每个调用点自己 split 再拼一遍的结果，就是每个调用点自己决定
 * 中间要不要加空格。
 */
export function monthPeriodLabel(month: string): string {
  const [year, part] = month.split('-')
  return `${year} 年 ${monthName(Number(part))}`
}

/**
 * 票脚上的编号：`2026-10` → `202610`。
 *
 * ★ 抽出来之前，这一句 `month.replace('-', '')` 在 5 个文件里各写了一遍。
 *
 * 重复两次的事不值一提，重复五次就是一个概念没有名字 —— 而票编号是有
 * 格式约定的东西（去横杠、不补前导零），改一次就得记得改五处。
 * 而漏改的后果很安静：同一叠纸里有两张编号格式不一样。
 */
export function receiptCode(month: string): string {
  return month.replace('-', '')
}

/** 'YYYY-MM' → '十月'。用于趋势这种连续月份，年份在标题里已经说过了。 */
export function monthShortName(month: string): string {
  return monthName(Number(month.slice(5, 7)))}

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

/**
 * 某年某月有几天。
 *
 * 用「下个月的第 0 天」这个写法而不是闰年判断：`Date` 自己知道每月的天数，
 * 而平闰年的规则（4 年一闰、百年不闰、四百年再闰）自己写一遍就是又一处
 * 可能错、且只在 2100 年才露面的地方。
 *
 * `Date.UTC` 而不是 `new Date` —— 后者的月份溢出行为会受本地时区影响。
 */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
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

/**
 * 把 'YYYY-MM-DD' 解析成日历对象。
 *
 * 不用 `new Date('2026-08-14')`：那条路径按 **UTC** 解释纯日期串，
 * 在 UTC+8 会变成 8 月 14 日早上 8 点（还好），但在 UTC-5 会变成 13 日。
 * 日历控件要的是「哪一天」这个纯概念，不是某个时刻。
 */
export function parseDateKey(key: string): CalendarDate {
  return parseDate(key)
}

/** 日历对象 → 'YYYY-MM-DD' */
export function calendarToDateKey(date: CalendarDate): string {
  return date.toString()
}

/** 本地时区的今天，日历控件的默认值 */
export function todayCalendarDate(): CalendarDate {
  return today(getLocalTimeZone())
}

/**
 * 人类读的日期：「今天」「昨天」「8月14日 周三」。
 *
 * 不用「2 天前」这类相对说法：记账时人回想的是「上周五那顿饭」，
 * 而不是「7 天前」。「几天前」还得在脑子里做一次减法。
 */
export function friendlyDateKey(key: string, reference: Date = new Date()): string {
  const short = shortDateKey(key, reference)
  // 「今天 周三」不必说 —— 今天就是今天。相对词本身已经比星期更精确了。
  if (short === '今天' || short === '昨天') return short

  const [year, month, day] = key.split('-').map(Number)
  return `${short} 周${weekdayName(dateFromParts(reference, year!, month!, day!))}`
}

/**
 * 「今天 / 昨天 / 10月17日 / 2027年3月5日」—— 不带星期。
 *
 * 周期规则的列表用它而不是 friendlyDateKey：「每周六」这一行里
 * 再跟一个「周六」是同一件信息说两遍，而那个重复会让读者以为
 * 它们是两个不同的约束（一个是规则、一个是具体某个周六）。
 *
 * 跨年时带上年份：「下次 3月5日」在 12 月看到会让人以为是下个月。
 */
export function shortDateKey(key: string, reference: Date = new Date()): string {
  const todayKey = toDateKey(reference)

  const yesterday = new Date(reference)
  yesterday.setDate(yesterday.getDate() - 1)
  if (key === todayKey) return '今天'
  if (key === toDateKey(yesterday)) return '昨天'

  const [year, month, day] = key.split('-').map(Number)
  return year === reference.getFullYear() ? `${month}月${day}日` : `${year}年${month}月${day}日`
}

/**
 * 把「年月日」装回一个 Date，只为了取它的星期几。
 *
 * 逐级 set 而不是 `new Date(y, m - 1, d)`：后者在 1 月 31 日调
 * setMonth(1)（2 月）时会溢出到 3 月 2 日 —— 那是个真实的坑，
 * 而这里只需要一个与参考日同年同月同日的日期。
 */
function dateFromParts(reference: Date, year: number, month: number, day: number): Date {
  const date = new Date(reference)
  date.setFullYear(year, month - 1, 1)
  date.setDate(day)
  return date
}

/**
 * 账簿日期栏用的短标签：14 → "14"
 * 与 dayOfMonth 的区别是它直接吃 'YYYY-MM-DD'。
 */
export function dayOfDateKey(key: string): string {
  return String(Number(key.slice(8, 10)))
}

/** 'YYYY-MM-DD' → 该日的星期名（日/一/…/六） */
export function weekdayOfDateKey(key: string): string {
  const [year, month, day] = key.split('-').map(Number)
  return weekdayName(new Date(year ?? 2000, (month ?? 1) - 1, day ?? 1))
}

/** 在 'YYYY-MM-DD' 上加减天数，返回新的键 */
export function shiftDateKey(key: string, days: number): string {
  const [year, month, day] = key.split('-').map(Number)
  const date = new Date(year ?? 2000, (month ?? 1) - 1, day ?? 1)
  date.setDate(date.getDate() + days)
  return toDateKey(date)
}

/** 'YYYY-MM' → 上一个 / 下一个月 */
export function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number)
  const date = new Date(year ?? 2000, (month ?? 1) - 1, 1)
  date.setMonth(date.getMonth() + delta)
  return toMonthKey(date)
}
