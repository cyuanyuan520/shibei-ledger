/**
 * 打开应用时把该发生的周期账补出来。
 *
 * ── 为什么在这里而不是在页面里 ──
 *
 * 必须在**第一份数据被读取之前**完成。放在概览页的 onMounted 里的话，
 * 概览已经开始读 `/api/summary` 了，而补生成还在路上 —— 于是页面会先
 * 显示一批不含新账的数字，几百毫秒后再跳一次。那种「数字自己变了」
 * 的观感比慢一点更糟，因为用户会怀疑自己看错了。
 *
 * 所以挂在路由守卫上：会话确认有效之后、放行到数据页之前。
 *
 * ── 为什么用 localStorage 记「今天跑过了」 ──
 *
 * 补生成是幂等的，多跑没有正确性问题，但它是每次打开账本都要发的
 * 一个额外请求。对绝大多数没有周期规则的用户，这个请求的唯一作用
 * 就是消耗一次 Neon 往返（冷启动时可能好几秒）。
 *
 * 用「今天」而不是「本次会话」：补生成要补的是**新的那一天**，
 * 同一天内再打开不需要重算。第二天第一次打开时闸门自动打开。
 *
 * 用客户端本地日期而不是服务端日期：闸门是给用户省一次请求用的，
 * 而用户的「今天」就是他手机上的今天。服务端的日期仍然由服务端自己算，
 * 两者不一致最多让闸门早开或晚开一天，不会有正确性后果。
 */
import { toDateKey } from '@/lib/date'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'

const CHECKED_KEY = 'shibei.recurring.checked-on'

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
  const today = toDateKey(new Date())

  if (readChecked() === today) return
  if (inFlight !== null) return inFlight

  inFlight = (async () => {
    try {
      const result = await queries.runRecurring()

      // 只有在请求**成功**之后才落闸。先落闸再发请求的话，
      // 一次网络抖动会让这一整天都不再重试 —— 而那笔账本该今天补上。
      writeChecked(today)

      if (result.created > 0) {
        // 有新的账目落库 → 让已经打开的页面重新读取。
        // 正常情况下此时页面还没开始读数据（守卫还没放行），
        // 但用户从别的页面切回来时会有已挂载的视图在监听 revision。
        useLedgerStore().touch()
      }
    } catch {
      // ★ 静默失败是有意的。
      //
      // 补生成是一次机会性的补齐，不是用户主动发起的操作 ——
      // 为它弹一个「周期记账失败」的提示，用户既看不懂也不知道能做什么，
      // 而那一刻他明明可以正常记账。失败就不落闸，下次打开自动重试。
    } finally {
      inFlight = null
    }
  })()

  return inFlight
}
