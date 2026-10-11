/**
 * 「记一笔」面板的开关状态。
 *
 * 放在模块级而不是 pinia：它只有一个布尔值和一条编辑中的记录，
 * 没有任何派生状态，而它需要被**非组件**的代码调用（比如底部导航的点击处理）。
 * 为这些引入一个 store 只会多一层间接。
 *
 * 面板在 AppShell 里挂载一次并常驻。做成每个页面各挂一个的话，
 * 从概览跳到流水时面板会被卸载重建 —— 用户正在输入到一半的金额就没了。
 */
import { ref } from 'vue'
import type { TransactionDto } from '@shared/contracts'

const open = ref(false)
/** null = 新建；有值 = 编辑这一笔 */
const editing = ref<TransactionDto | null>(null)

/** 新建一笔。可指定默认日期（流水页在某一天里点「记一笔」时用得上）。 */
export function openTxnSheet(): void {
  editing.value = null
  open.value = true
}

/**
 * 修改一笔已存在的流水。
 *
 * 注意面板里**不允许改类型**：把支出改成转账涉及分类清空、转入账户补齐、
 * 两个账户余额同时变动，改到一半失败会留下一个自相矛盾的账目。
 * 服务端的 PATCH 也是同样态度。
 */
export function openTxnSheetForEdit(transaction: TransactionDto): void {
  editing.value = transaction
  open.value = true
}

export function useTxnSheet() {
  return { open, editing }
}
