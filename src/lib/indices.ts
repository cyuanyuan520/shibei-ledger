/** 消费指数：给当月支出做一次「体检」，每项给出数值与固定分档标签。 */
import type { CategoryShareDto, TrendPointDto } from '@shared/contracts'
import { formatPercent } from '@/lib/statistics'

/** 单笔不超过 20 元的支出算作「拿铁」。 */
export const LATTE_MAX_CENTS = 2000

export interface IndexReading {
  /** 原始值：比例（0..1）或月数；无法计算时为 null */
  value: number | null
  /** 展示文本，无法计算时是「—」 */
  text: string
  /** 分档标签，无法计算时为 null */
  label: string | null
  /** 细线进度比例（0..1），无法计算时为 null */
  bar: number | null
}

export interface ConsumerIndices {
  engel: IndexReading
  hedonism: IndexReading
  latte: IndexReading
  survival: IndexReading
}

interface Tier {
  /** 达到这个值（含）即该档，按从高到低排列 */
  min: number
  label: string
}

const ENGEL_TIERS: readonly Tier[] = [
  { min: 0.6, label: '贫困' },
  { min: 0.5, label: '温饱' },
  { min: 0.4, label: '小康' },
  { min: 0.3, label: '富裕' },
  { min: 0, label: '富足' },
]

const HEDONISM_TIERS: readonly Tier[] = [
  { min: 0.4, label: '及时行乐' },
  { min: 0.25, label: '均衡' },
  { min: 0.1, label: '克制' },
  { min: 0, label: '苦行僧' },
]

const LATTE_TIERS: readonly Tier[] = [
  { min: 0.5, label: '蚂蚁搬家' },
  { min: 0.3, label: '琐碎' },
  { min: 0.15, label: '正常' },
  { min: 0, label: '极简' },
]

const SURVIVAL_TIERS: readonly Tier[] = [
  { min: 6, label: '从容' },
  { min: 3, label: '安全' },
  { min: 1, label: '偏紧' },
  { min: 0, label: '告急' },
]

const NONE: IndexReading = { value: null, text: '—', label: null, bar: null }

function tierOf(value: number, tiers: readonly Tier[]): string {
  return (tiers.find((tier) => value >= tier.min) ?? tiers[tiers.length - 1]!).label
}

/** 占比类指数：分母为零时不可计算，界面显示「—」。 */
function shareReading(partCents: number, totalCents: number, tiers: readonly Tier[]): IndexReading {
  if (totalCents <= 0) return NONE
  const value = partCents / totalCents
  return { value, text: formatPercent(value), label: tierOf(value, tiers), bar: Math.min(1, value) }
}

/** 按一级分类名称取金额；用户改名后这个分类就不再计入对应指数。 */
function amountOfCategory(list: readonly CategoryShareDto[], names: readonly string[]): number {
  return list
    .filter((item) => names.includes(item.name.trim()))
    .reduce((sum, item) => sum + item.amountCents, 0)
}

/** 没设预算时的分母：有账目的已结束月份的月均支出。 */
export function fallbackMonthlyExpenseCents(trend: readonly TrendPointDto[], today: string): number | null {
  const currentMonth = today.slice(0, 7)
  const recorded = trend.filter((point) =>
    point.month < currentMonth && (point.expenseCents > 0 || point.incomeCents > 0))
  if (recorded.length === 0) return null
  return Math.round(recorded.reduce((sum, point) => sum + point.expenseCents, 0) / recorded.length)
}

function survivalReading(netWorthCents: number, denominatorCents: number | null): IndexReading {
  if (netWorthCents <= 0 || denominatorCents === null || denominatorCents <= 0) return NONE
  const value = netWorthCents / denominatorCents
  return {
    value,
    text: `${value.toFixed(1)} 个月`,
    label: tierOf(value, SURVIVAL_TIERS),
    bar: Math.min(1, value / 6),
  }
}

export function consumerIndices(input: {
  expenseCents: number
  smallExpenseCents: number
  expenseByCategory: readonly CategoryShareDto[]
  netWorthCents: number
  /** 当月总预算；null 表示没设 */
  budgetCents: number | null
  monthlyTrend: readonly TrendPointDto[]
  today: string
}): ConsumerIndices {
  const total = input.expenseCents
  const denominator = input.budgetCents !== null && input.budgetCents > 0
    ? input.budgetCents
    : fallbackMonthlyExpenseCents(input.monthlyTrend, input.today)

  return {
    engel: shareReading(amountOfCategory(input.expenseByCategory, ['餐饮']), total, ENGEL_TIERS),
    hedonism: shareReading(amountOfCategory(input.expenseByCategory, ['购物', '娱乐']), total, HEDONISM_TIERS),
    latte: shareReading(input.smallExpenseCents, total, LATTE_TIERS),
    survival: survivalReading(input.netWorthCents, denominator),
  }
}
