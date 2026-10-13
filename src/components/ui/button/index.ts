import { cva, type VariantProps } from 'class-variance-authority'

export { default as Button } from './Button.vue'

/** 按钮以填充、边框与字重区分层级，危险操作使用双线边框。 */
export const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md',
    'text-sm font-medium transition-colors select-none',
    // 禁用状态使用线框，不使用半透明填充。
    'disabled:pointer-events-none disabled:bg-rule-soft disabled:text-ink-faint disabled:border-rule-soft disabled:shadow-none',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-ink text-paper hover:bg-ink-soft active:bg-ink-soft',
        outline: 'border border-ink bg-transparent text-ink hover:bg-paper-sunk active:bg-rule-soft',
        subtle: 'bg-paper-sunk text-ink hover:bg-rule-soft active:bg-rule',
        ghost: 'text-ink hover:bg-paper-sunk active:bg-rule-soft',
        // 「危险」在黑白里靠字重与框的粗细承担，不靠颜色
        destructive: 'border-2 border-ink bg-transparent font-medium text-ink hover:bg-ink hover:text-paper',
        link: 'text-ink underline underline-offset-4',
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
