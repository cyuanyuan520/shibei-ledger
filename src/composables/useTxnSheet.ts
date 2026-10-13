/** 全局记账面板状态，由 AppShell 常驻挂载，切页不丢失输入。 */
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

/** 编辑已有账目，不允许更改账目类型。 */
export function openTxnSheetForEdit(transaction: TransactionDto): void {
  editing.value = transaction
  open.value = true
}

export function useTxnSheet() {
  return { open, editing }
}
