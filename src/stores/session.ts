/**
 * 会话状态。
 *
 * 「记住访问状态」的用户要求的落点就在这里：应用启动时问一次服务端
 * 「我手上的 Cookie 还有效吗」，有效就直接进账簿，用户不会再看到密钥页。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ApiError, SESSION_EXPIRED_EVENT, api } from '@/lib/api'
import { useLedgerStore } from '@/stores/ledger'

export type SessionStatus = 'unknown' | 'checking' | 'authenticated' | 'anonymous'

interface SessionResponse {
  authenticated: boolean
}

interface LoginResponse {
  authenticated: boolean
  expiresInSeconds: number
}

export const useSessionStore = defineStore('session', () => {
  const status = ref<SessionStatus>('unknown')
  const errorMessage = ref<string | null>(null)

  const authenticated = computed(() => status.value === 'authenticated')

  /** 启动时或路由守卫里调用。并发调用会被去重，不会打出多个请求。 */
  let inFlight: Promise<void> | null = null

  async function refresh(): Promise<void> {
    if (inFlight) return inFlight
    status.value = 'checking'

    inFlight = (async () => {
      try {
        const data = await api.get<SessionResponse>('/api/auth/session')
        status.value = data.authenticated ? 'authenticated' : 'anonymous'
      } catch {
        // 会话探测失败不应该把用户挡在门外并显示一个吓人的错误：
        // 只要没拿到明确答复，就当未登录处理，让密钥页去承担后续判断。
        status.value = 'anonymous'
      } finally {
        inFlight = null
      }
    })()

    return inFlight
  }

  async function login(key: string): Promise<boolean> {
    errorMessage.value = null
    try {
      await api.post<LoginResponse>('/api/auth/login', { key })
      status.value = 'authenticated'
      return true
    } catch (err) {
      status.value = 'anonymous'
      errorMessage.value =
        err instanceof ApiError
          ? err.message
          : '登录失败，请稍后再试。'
      return false
    }
  }

  async function logout(): Promise<void> {
    errorMessage.value = null
    try {
      await api.post('/api/auth/logout')
    } catch {
      // 服务端没清掉也不要紧：本地状态必须清干净，
      // 否则用户会以为自己没登出成功而反复点击。
    }
    status.value = 'anonymous'
    // 账户与分类是上一本账簿的。不清掉的话，用户用另一个密钥登录后
    // 会在写入之前的一瞬间看到上一本的账户列表 —— 那看起来就像数据串了。
    useLedgerStore().reset()
  }

  function clearError(): void {
    errorMessage.value = null
  }

  /** 任意请求遇到 401 时，把状态切回未登录，由路由守卫把人送回密钥页 */
  function handleExpired(): void {
    if (status.value === 'authenticated') status.value = 'anonymous'
    useLedgerStore().reset()
  }

  window.addEventListener(SESSION_EXPIRED_EVENT, handleExpired)

  return { status, errorMessage, authenticated, refresh, login, logout, clearError }
})
