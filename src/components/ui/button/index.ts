import { cva, type VariantProps } from 'class-variance-authority'

export { default as Button } from './Button.vue'

/**
 * 按钮变体。
 *
 * 遵循 shadcn-vue 的约定（变体定义在 index.ts），这样用
 * `scripts/fetch-shadcn.mjs` 追加组件时不会与既有结构冲突。
 *
 * ── 在只有黑白的体系里怎么表达层级 ──
 *
 * 颜色被拿掉之后，剩下的对比手段只有三种：**填充、描边、字重**。
 * 于是层级不再是「不同颜色」，而是「从实心到空心的一道刻度」：
 *
 *   default      实心黑 + 白字  ← 最强。整屏只有主操作用它
 *   destructive  双线黑框       ← 刻意的「重框」：不用红色也能让人觉得要小心
 *   outline      单线黑框
 *   subtle       浅底无框
 *   ghost        只有字
 *
 * 按钮是「机器」那一侧的东西，所以它可以有 6px 圆角 ——
 * 而小票纸（.receipt）永远是 0。圆角的有无本身就是「这是机器还是纸」
 * 这个二分的一部分。
 */
export const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md',
    'text-sm font-medium transition-colors select-none',
    // 禁用态不用半透明：黑色去掉不透明度会变成一块不属于这套墨阶的脏灰。
    // 改成「一条空的横线框」—— 既在墨阶里，也真的像「不可用」。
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
