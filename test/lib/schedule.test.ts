import { describe, expect, test } from 'vitest'
import { catchUpWarning, describeSchedule, editStartWarning, type ScheduleShape } from '@/lib/schedule'

const weekly: ScheduleShape = {
  frequency: 'weekly', intervalCount: 1, dayOfWeek: 6, dayOfMonth: null,
}

describe('周期规则文案', () => {
  test.each<[number, string]>([
    [1, '每周六'],
    [2, '每 2 周，周六'],
    [3, '每 3 周，周六'],
  ])('每 %i 周的说明保留完整星期名称', (intervalCount, expected) => {
    expect(describeSchedule({ ...weekly, intervalCount })).toBe(expected)
  })

  test('开始日期在过去时说明估算补记数量', () => {
    expect(catchUpWarning('2026-01-01', '2026-02-01', 365)).toBe('保存后约补记 31 笔历史账目')
  })

  test.each(['2026-02-01', '2026-03-01'])('今天或未来的开始日期 %s 不提示历史补记', (startsOn) => {
    expect(catchUpWarning(startsOn, '2026-02-01', 365)).toBeNull()
  })

  test('提前开始日期须提示重复记录与已删除账目的影响', () => {
    const warning = editStartWarning('2026-01-01', '2026-02-01', '2026-03-01', 12)
    expect(warning).toContain('下次打开')
    expect(warning).toContain('已有记录不重复')
    expect(warning).toContain('已删除的周期账目可能重新生成')
  })

  test('开始日期未提前时不提示重新补记', () => {
    expect(editStartWarning('2026-02-01', '2026-02-01', '2026-03-01', 12)).toBeNull()
    expect(editStartWarning('2026-03-01', '2026-02-01', '2026-03-01', 12)).toBeNull()
  })
})
