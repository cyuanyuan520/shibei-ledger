/** API 客户端，统一凭据、错误处理与会话失效通知。 */

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, message: string, code = 'error') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }

  /** 网络层失败（断网、DNS、被拦截），不是服务端返回的业务错误 */
  get isNetworkError(): boolean {
    return this.status === 0
  }
}

/** 会话失效时广播，由 session store 统一处理 */
export const SESSION_EXPIRED_EVENT = 'shibei:session-expired'

function messageForStatus(status: number): string {
  switch (status) {
    case 401:
      return '登录状态已失效，请重新输入访问密钥。'
    case 403:
      return '没有权限执行这个操作。'
    case 404:
      return '请求的资源不存在。'
    case 429:
      return '操作过于频繁，请稍后再试。'
    case 503:
      return '服务暂时不可用，请稍后再试。'
    default:
      return '请求失败，请稍后再试。'
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!navigator.onLine) throw new ApiError(0, '当前离线，联网后可重试。', 'network_error')
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      headers,
      // 同源请求默认就会带 Cookie，显式写出来是为了让意图可读
      credentials: 'same-origin',
      signal: init.signal ?? AbortSignal.timeout(15_000),
    })
  } catch {
    throw new ApiError(0, '无法连接服务器，请检查网络后重试。', 'network_error')
  }

  const text = await response.text()
  let payload: unknown
  if (text !== '') {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = undefined
    }
  }

  if (!response.ok) {
    const data = payload as { error?: string; code?: string } | undefined
    const code = data?.code ?? 'error'
    const error = new ApiError(response.status, data?.error ?? messageForStatus(response.status), code)

    // 只有「守卫拒绝」属于会话失效；登录接口自己返回的 401（密钥不对）
    // 不该把用户踢回密钥页——他本来就在那里。
    if (response.status === 401 && code === 'unauthorized') {
      window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT))
    }

    throw error
  }

  return payload as T
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  post: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    apiFetch<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: <T>(path: string) => apiFetch<T>(path, { method: 'DELETE' }),
}
