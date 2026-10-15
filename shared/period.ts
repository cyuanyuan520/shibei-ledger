/** 前后端共用的纯日期计算，不依赖运行环境或数据库。 */
export function monthRange(month: string): { from: string; to: string } {
  const [year, part] = month.split('-').map(Number) as [number, number]
  return { from: `${month}-01`, to: `${month}-${new Date(Date.UTC(year, part, 0)).getUTCDate()}` }
}

export function addMonths(month: string, delta: number): string {
  const [year, part] = month.split('-').map(Number) as [number, number]
  const date = new Date(Date.UTC(year, part - 1 + delta, 1))
  return date.toISOString().slice(0, 7)
}

export function elapsedDaysInMonth(month: string, today: string): number {
  return Number((month === today.slice(0, 7) ? today : monthRange(month).to).slice(8, 10))
}
