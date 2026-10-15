/** 路由放行前补记周期账目，以本地日期记录当日完成状态。 */
import { toDateKey } from '@/lib/date'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'

const CHECKED_KEY = 'shibei.recurring.checked-on'

/** 每次最多补记三轮，未完成的记录留待下次，避免长时间阻塞导航。 */
const MAX_ROUNDS = 3

/** 同一时刻只跑一次。路由守卫可能被连续触发（快速连点导航）。 */
let inFlight: Promise<void> | null = null

function readChecked(): string | null {
  try {
    return localStorage.getItem(CHECKED_KEY)
  } catch {
    // 隐私模式或存储被禁用。当作「没跑过」——多一次请求，但功能不受影响。
    return null
  }
}

function writeChecked(day: string): void {
  try {
    localStorage.setItem(CHECKED_KEY, day)
  } catch {
    // 写不进去只是下次会多跑一次，不是错误
  }
}

export async function ensureRecurringCaughtUp(): Promise<void> {
  if (!navigator.onLine) return
  const today = toDateKey(new Date())

  if (readChecked() === today) return
  if (inFlight !== null) return inFlight

  inFlight = (async () => {
    try {
      let created = 0
      let drained = true

      // 服务端每轮有写入上限，pending 时继续请求。
      for (let round = 0; round < MAX_ROUNDS; round += 1) {
        const result = await queries.runRecurring()
        created += result.created
        if (!result.pending) break
        // 最后一轮仍然 pending 就说明还没补完，不落闸，下次打开接着来
        if (round === MAX_ROUNDS - 1) drained = false
      }

      // 全部成功后才记录当日完成状态，失败时允许重试。
      if (drained) writeChecked(today)

      if (created > 0) {
        // 生成账目后通知已挂载视图刷新。
        useLedgerStore().touch()
      }
    } catch {
      // 自动补记失败时静默保留重试机会；已写入账目由唯一索引防重。
    } finally {
      inFlight = null
    }
  })()

  return inFlight
}
