/**
 * 图标注册表。
 *
 * 数据库里存的是图标**名字**（'UtensilsCrossed' 这样的字符串），界面再把它
 * 解析成组件。这样分类表不需要知道任何前端细节，导出与备份也保持可读。
 *
 * ── 为什么必须是显式白名单 ──
 * 写成 `import * as icons from '@lucide/vue'` 再按名字取，
 * 会把该包的 **6419 个图标全部**打进产物 —— 而且因为是从库里动态取值，
 * 打包器无法摇树，只能照单全收。首屏要多下几百 KB 的 SVG 定义。
 *
 * 这里只登记预置数据真正用到的名字。新增分类时从这里挑一个已有名字即可；
 * 真需要新图标时在这里加一行，是一次有意为之的改动，不是隐式依赖。
 */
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

/**
 * 按名字取图标组件。
 * 不做 `ICONS[name] ?? FALLBACK` 之外的任何猜测：名字对不上就是数据有问题，
 * 悄悄显示一个差不多的图标会让这类问题永远不被发现。
 */
export function resolveIcon(name: string | null | undefined): FunctionalComponent<LucideProps> {
  if (!name) return FALLBACK_ICON
  return ICONS[name as IconName] ?? FALLBACK_ICON
}

/** 全量可选图标名，供设置页的图标选择器使用 */
export const ICON_NAMES = Object.keys(ICONS) as IconName[]

/**
 * 图标的中文名。
 *
 * 给图标按钮当可访问名用。直接用 lucide 的英文标识（`CircleEllipsis`）不行：
 * 读屏会把它念成一串没有意义的字母，而用户根本不知道那个图标长什么样 ——
 * 图标选择器对不用眼睛的用户来说，唯一能用的信息就是这个名字。
 */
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
