/** 周期规则的显示文案，实际执行日期由服务端计算。 */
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

/** 按频率、间隔与指定日期生成规则说明。 */
export function describeSchedule(rule: ScheduleShape): string {
  const every = rule.intervalCount
  const day = rule.dayOfMonth

  switch (rule.frequency) {
    case 'daily':
      return every === 1 ? '每天' : `每 ${every} 天`

    case 'weekly': {
      const weekday = rule.dayOfWeek != null ? WEEKDAY_LABELS[rule.dayOfWeek] : '每周'
      if (every === 1) return `每${weekday}`
      if (every === 2) return `每 2 周，${weekday}`
      return `每 ${every} 周，${weekday}`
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

/** 估算历史补记笔数，开始日期为今天或未来时不提示。 */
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
  return `保存后约补记 ${estimated} 笔历史账目`
}

/** 编辑时提示提前开始日期将重新检查历史账目。 */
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
  return `下次打开将检查约 ${estimated} 笔历史账目，已有记录不重复，已删除的周期账目可能重新生成`
}

/** 账户类型名，周期规则里也用它显示账户 */
export function accountKindLabel(kind: keyof typeof ACCOUNT_KIND_LABELS): string {
  return ACCOUNT_KIND_LABELS[kind]
}
