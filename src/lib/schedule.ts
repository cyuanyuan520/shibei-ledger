/**
 * 周期规则的中文描述。
 *
 * 放在前端而不是服务端：这是**展示**，不是领域逻辑。
 * 服务端只负责「下一次是哪天」（`nextOccurrence`），因为那个必须两边一致；
 * 而「每月 1 号」这句话怎么写只有界面关心，将来也只会因为界面需要而改。
 */
import { ACCOUNT_KIND_LABELS } from '@shared/domain'
import type { RecurrenceFrequency } from '@shared/domain'

export const FREQUENCY_LABELS: Record<RecurrenceFrequency, string> = {
  daily: '每天',
  weekly: '每周',
  monthly: '每月',
  yearly: '每年',
}

/** 0 = 周日。与数据库的 day_of_week 一致。 */
export const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

export const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'] as const

export interface ScheduleShape {
  frequency: RecurrenceFrequency
  intervalCount: number
  dayOfMonth: number | null
  dayOfWeek: number | null
}

/**
 * 一句话说清这条规则什么时候发生。
 *
 * 「每 1 个月」这种说法要避免 —— 中文里没有人这么说，
 * 而它恰恰是最常见的那个分支（intervalCount 默认就是 1）。
 */
export function describeSchedule(rule: ScheduleShape): string {
  const every = rule.intervalCount
  const day = rule.dayOfMonth

  switch (rule.frequency) {
    case 'daily':
      return every === 1 ? '每天' : `每 ${every} 天`

    case 'weekly': {
      const weekday = rule.dayOfWeek != null ? WEEKDAY_LABELS[rule.dayOfWeek] : '每周'
      if (every === 1) return `每${weekday}`
      if (every === 2) return `隔周的${weekday.replace('周', '')}`
      return `每 ${every} 周的${weekday.replace('周', '')}`
    }

    case 'monthly': {
      const suffix = day != null ? `${day} 号` : '每月'
      if (every === 1) return `每月 ${suffix}`
      return `每 ${every} 个月的 ${day ?? '同一天'} 号`
    }

    case 'yearly':
      return every === 1 ? '每年' : `每 ${every} 年`
  }
}

/**
 * 规则生效前会补出多少历史账目。
 *
 * 界面必须提前说这件事，而不是等用户点了保存才发现多出 60 笔账。
 * 返回 null 表示不会补（开始日期在将来，或者就是今天）。
 */
export function catchUpWarning(
  startsOn: string,
  today: string,
  occurrencesPerYear: number,
): string | null {
  if (startsOn >= today) return null

  const days = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${startsOn}T00:00:00Z`)) / 86_400_000,
  )
  if (days <= 1) return null

  const estimated = Math.max(1, Math.round((days / 365) * occurrencesPerYear))
  return `开始日期在过去，保存时会立刻补出大约 ${estimated} 笔账`
}

/**
 * 编辑态专用的提示。
 *
 * 编辑时不再说「会补出多少笔」（那个数已经在列表的「已生成 N 笔」里），
 * 而是要回答一个新建时不存在的问题：**把开始日期改早会发生什么**。
 *
 * 不提示的话，用户看到「保存成功」而「已生成 2 笔」没变，会以为保存没生效。
 */
export function editStartWarning(
  newStartsOn: string,
  originalStartsOn: string,
  today: string,
  occurrencesPerYear: number,
): string | null {
  if (newStartsOn >= originalStartsOn) return null
  if (newStartsOn >= today) return null

  const days = Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${newStartsOn}T00:00:00Z`)) / 86_400_000,
  )
  const estimated = Math.max(1, Math.round((days / 365) * occurrencesPerYear))
  return `开始日期改早，下一次打开账本时会补出大约 ${estimated} 笔历史账（已经有的不会重复）`
}

/** 账户类型名，周期规则里也用它显示账户 */
export function accountKindLabel(kind: keyof typeof ACCOUNT_KIND_LABELS): string {
  return ACCOUNT_KIND_LABELS[kind]
}
