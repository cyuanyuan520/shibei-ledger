import Dexie, { type Table } from 'dexie'
import type { AccountDto, CategoryDto, TransactionDto } from '@shared/contracts'

export interface PendingChange {
  sequence?: number
  id: string
  method: 'POST' | 'PATCH' | 'DELETE'
  transaction: TransactionDto
  /** 服务端明确拒绝的操作可由用户修正；断线不能当作未写入。 */
  errorStatus?: number
}

export interface LocalMeta {
  key: string
  value: string
}

/** 账目与待同步队列分开存储；服务器快照永远不会覆盖本机待同步操作。 */
export class LedgerDatabase extends Dexie {
  accounts!: Table<AccountDto, string>
  categories!: Table<CategoryDto, string>
  transactions!: Table<TransactionDto, string>
  outbox!: Table<PendingChange, number>
  meta!: Table<LocalMeta, string>
  resources!: Table<{ key: string; value: unknown; at: number }, string>

  constructor(name = 'shibei-ledger') {
    super(name)
    this.version(1).stores({
      accounts: 'id', categories: 'id', transactions: 'id, occurredOn',
      outbox: '++sequence, id', meta: 'key', resources: 'key',
    })
  }
}

export const localDb = new LedgerDatabase()

export async function hasOfflineSession(): Promise<boolean> {
  try { return Boolean((await localDb.meta.get('session'))?.value) } catch { return false }
}
