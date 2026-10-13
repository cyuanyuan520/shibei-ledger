// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ApiRequest, ApiResponse } from '../../api/_lib/route.ts'
import handler from '../../api/auth/login.ts'

const KEY = 'plain-access-key-0001'

interface State {
  status: number
  headers: Record<string, string>
  body: string
  ended: boolean
}

async function login(key: string, ip: string): Promise<State> {
  const state: State = { status: 0, headers: {}, body: '', ended: false }
  const res = {
    get statusCode() { return state.status },
    set statusCode(value: number) { state.status = value },
    get headersSent() { return false },
    get writableEnded() { return state.ended },
    setHeader: (name: string, value: unknown) => { state.headers[name.toLowerCase()] = String(value) },
    end: (chunk?: unknown) => { state.ended = true; if (chunk !== undefined) state.body += String(chunk) },
  }
  const req = {
    method: 'POST',
    url: '/api/auth/login',
    headers: { 'content-type': 'application/json' },
    body: { key },
    socket: { remoteAddress: ip },
  }
  await handler(req as unknown as ApiRequest, res as unknown as ApiResponse)
  return state
}

function payload(state: State): { code?: string; authenticated?: boolean } {
  return JSON.parse(state.body) as { code?: string; authenticated?: boolean }
}

/** 会话签名密钥与旧哈希默认清空，每条用例只关心访问密钥配置。 */
beforeEach(() => {
  vi.stubEnv('SESSION_SECRET', 's'.repeat(48))
  vi.stubEnv('APP_ACCESS_KEY_HASH', '')
})

afterEach(() => vi.unstubAllEnvs())

describe('登录接口', () => {
  test('正确密钥签发会话 Cookie，响应里不含密钥本身', async () => {
    vi.stubEnv('APP_ACCESS_KEY', KEY)
    const state = await login(KEY, '10.0.1.1')

    expect(state.status).toBe(200)
    expect(payload(state).authenticated).toBe(true)
    const cookie = state.headers['set-cookie'] ?? ''
    expect(cookie).toContain('sb_session=')
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Lax/)
    expect(state.body).not.toContain(KEY)
  })

  test('错误密钥返回 401，且不回显配置内容', async () => {
    vi.stubEnv('APP_ACCESS_KEY', KEY)
    const state = await login('wrong-access-key-0002', '10.0.1.2')

    expect(state.status).toBe(401)
    expect(payload(state).code).toBe('invalid_key')
    expect(state.body).not.toContain(KEY)
    expect(state.headers['set-cookie']).toBeUndefined()
  })

  test('空密钥与超长密钥在进入校验前被拒', async () => {
    vi.stubEnv('APP_ACCESS_KEY', KEY)
    expect((await login('', '10.0.1.3')).status).toBe(400)
    expect((await login('x'.repeat(513), '10.0.1.4')).status).toBe(400)
  })

  test('配置缺失返回 500，且不计入失败次数，不会把用户锁在限流里', async () => {
    vi.stubEnv('APP_ACCESS_KEY', '')
    for (let i = 0; i < 10; i++) {
      const state = await login('whatever-key-0003', '10.0.1.5')
      expect(state.status).toBe(500)
      expect(payload(state).code).toBe('missing_env')
    }

    vi.stubEnv('APP_ACCESS_KEY', KEY)
    expect((await login('wrong-access-key-0004', '10.0.1.5')).status).toBe(401)
  })

  test('配置过短返回 500，提示可诊断的错误码', async () => {
    vi.stubEnv('APP_ACCESS_KEY', 'too-short')
    const state = await login('too-short', '10.0.1.6')
    expect(state.status).toBe(500)
    expect(payload(state).code).toBe('weak_access_key')
  })

  test('连续失败达到上限后限流，成功登录会清空计数', async () => {
    vi.stubEnv('APP_ACCESS_KEY', KEY)
    for (let i = 0; i < 8; i++) {
      expect((await login('wrong-access-key-0005', '10.0.1.7')).status).toBe(401)
    }
    expect(payload(await login('wrong-access-key-0005', '10.0.1.7')).code).toBe('rate_limited')

    expect((await login(KEY, '10.0.1.8')).status).toBe(200)
    expect((await login('wrong-access-key-0006', '10.0.1.8')).status).toBe(401)
  })
})
