import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** 合并样式类，后传入的同类样式优先。 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
