import { cva, type VariantProps } from 'class-variance-authority'

export { default as Button } from './Button.vue'

/**
 * 按钮变体。
 *
 * 遵循 shadcn-vue 的约定（变体定义在 index.ts），这样以后用
 * `npx shadcn-vue@latest add xxx` 追加组件时不会与既有结构冲突。
 *
 * 与默认配方的差异全部来自「贝账」的设计语言：
 *   - 圆角来自 --radius-md = 2px，账簿没有圆角
 *   - 默认态是靛墨实底，那是这本账簿唯一允许的「重」色
 *   - 没有阴影；分层只靠线，不靠光影
 *   - outline 用墨色描边而非灰色，与账簿横线同一支笔
 */
export const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md',
    'text-sm font-medium transition-colors select-none',
    // 禁用态不用半透明：靛墨去掉 45% 不透明度后会变成一块不属于这个色盘的脏灰蓝，
    // 而且它是页面上最重的元素。改成「一条空的横线框」—— 既在色盘内，也真的像「不可用」。
    'disabled:pointer-events-none disabled:bg-rule-soft disabled:text-ink-faint disabled:border-rule-soft',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary-deep active:bg-primary-deep',
        outline: 'border border-ink text-ink hover:bg-paper-sunk active:bg-rule-soft',
        subtle: 'bg-paper-sunk text-ink hover:bg-rule-soft active:bg-rule',
        ghost: 'text-ink hover:bg-paper-sunk active:bg-rule-soft',
        destructive: 'bg-destructive text-destructive-foreground hover:opacity-90',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-9 px-3 text-[0.8125rem]',
        default: 'h-11 px-4',
        lg: 'h-12 px-6 text-[0.9375rem]',
        icon: 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export type ButtonVariants = VariantProps<typeof buttonVariants>
