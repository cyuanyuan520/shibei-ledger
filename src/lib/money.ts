/**
 * 金额。
 *
 * 全系统以「整数分」存储与传输，前端只在最后一刻格式化成文字。
 * 用浮点数存钱是记账软件最经典的自伤：0.1 + 0.2 !== 0.3，
 * 到了月末汇总就会莫名其妙少一分钱，而用户完全无从解释。
 */

/** 用来占位的「没有数字」标记。等宽字体里它是唯一对齐的中性空值。 */
export const AMOUNT_PLACEHOLDER = '—'

const yuanFormatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: true,
})

/**
 * 整数分 → 显示用字符串，不带符号。
 * 例：328050 → "3,280.50"
 */
export function formatYuan(cents: number): string {
  return yuanFormatter.format(Math.abs(cents) / 100)
}

/** 负数（U+2212）。比 ASCII 连字符长、也更居中，等宽列里读起来更稳。 */
const MINUS = '\u2212'

/**
 * 带符号的金额。
 * 支出用减号，收入用加号 —— 加减号是账簿语义的一部分，不是装饰。
 */
export function formatSignedYuan(cents: number): string {
  const sign = cents < 0 ? MINUS : '+'
  return `${sign}${formatYuan(cents)}`
}

/** 带 ¥ 的金额，用于结余等处 */
export function formatYuanWithSymbol(cents: number): string {
  const sign = cents < 0 ? MINUS : ''
  return `${sign}¥${formatYuan(cents)}`
}

/**
 * 把用户输入的元转成整数分。
 * 接受全角数字与全角句点（中文输入法下极容易打出来），
 * 超过两位小数直接拒绝而不是悄悄四舍五入 —— 记账软件不该替用户改数字。
 *
 * @returns 整数分；无法解析时返回 null
 */
export function parseYuanToCents(input: string): number | null {
  const normalized = input
    .normalize('NFKC')
    .replace(/[,\s¥\uFFE5]/g, '')
    .trim()

  if (normalized === '') return null
  if (!/^-?\d*(\.\d{0,2})?$/.test(normalized)) return null
  if (normalized === '-' || normalized === '.' || normalized === '-.') return null

  const negative = normalized.startsWith('-')
  const digits = negative ? normalized.slice(1) : normalized
  const [whole = '0', fraction = ''] = digits.split('.')

  const cents =
    Number.parseInt(whole || '0', 10) * 100 + Number.parseInt((fraction + '00').slice(0, 2), 10)

  if (!Number.isSafeInteger(cents)) return null
  return negative ? -cents : cents
}

/**
 * 整数分 → 输入框里可继续编辑的裸数字串（不带千位分隔符）。
 * 例：328050 → "3280.50"
 */
export function centsToInputValue(cents: number): string {
  const abs = Math.abs(cents)
  const whole = Math.floor(abs / 100)
  const fraction = abs % 100
  return `${cents < 0 ? '-' : ''}${whole}.${String(fraction).padStart(2, '0')}`
}

/**
 * 只保留金额字符，供自定义数字键盘使用。
 * 规则：最多一个小数点、最多两位小数、最多 9 位整数（约 10 亿元，够用且能防溢出）。
 */
export function sanitizeAmountInput(raw: string): string {
  const value = raw.normalize('NFKC').replace(/[^\d.]/g, '')

  const firstDot = value.indexOf('.')
  if (firstDot < 0) return value.slice(0, 9)

  const whole = value.slice(0, firstDot).slice(0, 9)
  const fraction = value.slice(firstDot + 1).replace(/\./g, '').slice(0, 2)
  return `${whole}.${fraction}`
}
