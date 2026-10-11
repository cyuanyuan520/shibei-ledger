import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * 合并 class，后者覆盖前者。
 * tailwind-merge 需要能认出我们自定义的颜色名（bg-paper / text-ink 等）：
 * 它的 `text-*` 规则会先判断值是否看起来像字号，不像才当颜色处理，
 * 而 paper / ink / shell 都不是字号，所以无需额外配置即可正确合并。
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
