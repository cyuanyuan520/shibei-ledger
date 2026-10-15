/** 会话状态，启动时检查 Cookie 是否有效。 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { ApiError, SESSION_EXPIRED_EVENT, api } from '@/lib/api'
import { clearResourceCache } from '@/lib/resource-cache'
import { useLedgerStore } from '@/stores/ledger'
import { hasOfflineSession, localDb } from '@/lib/offline-db'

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
        if (data.authenticated) {
          if (!await hasOfflineSession()) await localDb.meta.put({ key: 'session', value: crypto.randomUUID() })
        } else await localDb.meta.delete('session')
      } catch (error) {
        // 只有连接失败可使用本机已登录状态，401/403 不得离线放行。
        status.value = error instanceof ApiError && error.isNetworkError && await hasOfflineSession()
          ? 'authenticated' : 'anonymous'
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
      await localDb.meta.put({ key: 'session', value: crypto.randomUUID() })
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
    // 先撤销本机访问，防止在途同步在退出后恢复私人数据。
    await localDb.transaction('rw', localDb.meta, localDb.outbox, async () => {
      if (await localDb.outbox.count() > 0) throw new ApiError(0, '还有账目未同步，请联网同步后再退出。')
      await localDb.meta.delete('session')
    })
    try {
      await api.post('/api/auth/logout')
    } catch {
      // 服务端退出失败时仍须清空本地状态。
    }
    status.value = 'anonymous'
    // 清空共享数据，避免重新登录后显示旧会话内容。
    useLedgerStore().reset()
    // 清除未加密的本地资源缓存，避免退出后泄露账目。
    clearResourceCache()
    await localDb.transaction('rw', localDb.tables, async () => {
      for (const table of localDb.tables) await table.clear()
    })
    localStorage.removeItem('shibei.recurring.checked-on')
  }

  function clearError(): void {
    errorMessage.value = null
  }

  /** 任意请求遇到 401 时，把状态切回未登录，由路由守卫把人送回密钥页 */
  function handleExpired(): void {
    if (status.value === 'authenticated') status.value = 'anonymous'
    useLedgerStore().reset()
    // 未同步队列保留，重新验证密钥后继续同步。
    void localDb.meta.delete('session')
    clearResourceCache()
  }

  window.addEventListener(SESSION_EXPIRED_EVENT, handleExpired)

  return { status, errorMessage, authenticated, refresh, login, logout, clearError }
})
