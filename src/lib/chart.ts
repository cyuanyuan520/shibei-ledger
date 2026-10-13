/** 圆环与图例共用同一组墨色：越深表示占比越大，顺序与圆弧一致。 */

export interface DonutTone {
  color: string
  opacity: number
}

const TONES = [1, 0.68, 0.45, 0.28, 0.15]

export function donutTone(index: number): DonutTone {
  return { color: 'var(--ink)', opacity: TONES[index] ?? TONES[TONES.length - 1]! }
}

/** 高亮某一段时其余段降到这个强度。 */
export const DIMMED_RATIO = 0.3
