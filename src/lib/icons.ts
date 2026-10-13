/** 图标白名单，将数据库中的名称映射到组件，避免打包全部图标。 */
import {
  Baby,
  Banknote,
  Bus,
  ChartLine,
  CircleEllipsis,
  CreditCard,
  Gift,
  GraduationCap,
  HandCoins,
  House,
  Landmark,
  MessageCircle,
  PiggyBank,
  ShoppingBag,
  Smartphone,
  Stethoscope,
  Store,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
  type LucideProps,
} from '@lucide/vue'
import type { FunctionalComponent } from 'vue'

/** 图标名 → 组件。键名必须与 db/seed-data.ts 里写的字符串一致。 */
export const ICONS = {
  Baby,
  Banknote,
  Bus,
  ChartLine,
  CircleEllipsis,
  CreditCard,
  Gift,
  GraduationCap,
  HandCoins,
  House,
  Landmark,
  MessageCircle,
  PiggyBank,
  ShoppingBag,
  Smartphone,
  Stethoscope,
  Store,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
} satisfies Record<string, FunctionalComponent<LucideProps>>

export type IconName = keyof typeof ICONS

/** 未知名字时的替身。用一个「还有个东西」的图标，而不是空白 —— 空白看起来像加载失败。 */
export const FALLBACK_ICON = CircleEllipsis

/** 按名称获取图标，未知名称使用统一占位图标。 */
export function resolveIcon(name: string | null | undefined): FunctionalComponent<LucideProps> {
  if (!name) return FALLBACK_ICON
  return ICONS[name as IconName] ?? FALLBACK_ICON
}

/** 全量可选图标名，供设置页的图标选择器使用 */
export const ICON_NAMES = Object.keys(ICONS) as IconName[]

/** 图标按钮的中文无障碍名称。 */
export const ICON_LABELS: Record<IconName, string> = {
  Baby: '婴儿',
  Banknote: '纸币',
  Bus: '公交',
  ChartLine: '走势图',
  CircleEllipsis: '其他',
  CreditCard: '银行卡',
  Gift: '礼物',
  GraduationCap: '学位帽',
  HandCoins: '给钱',
  House: '房屋',
  Landmark: '银行',
  MessageCircle: '聊天',
  PiggyBank: '存钱罐',
  ShoppingBag: '购物袋',
  Smartphone: '手机',
  Stethoscope: '听诊器',
  Store: '店铺',
  TrendingUp: '上升',
  UtensilsCrossed: '餐具',
  Wallet: '钱包',
}
