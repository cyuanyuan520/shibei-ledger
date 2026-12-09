// @vitest-environment node
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import apiHandler from '../../api/index.ts'
import { parseApiQuery, resolveApiRoute } from '../../server/router.ts'
import { pathId } from '../../server/_lib/validators.ts'
import type { ApiRequest, ApiResponse } from '../../server/_lib/http.ts'

const { sqlTag } = vi.hoisted(() => ({ sqlTag: vi.fn() }))
vi.mock('../../server/_lib/db.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/db.ts')>(),
  sql: () => sqlTag,
  db: () => { throw new Error('此分发测试不得访问数据库') },
}))

const ID = '00000000-0000-4000-8000-000000000001'
const OTHER_ID = '00000000-0000-4000-8000-000000000002'
const KEY = 'router-access-key-0001'
const protectedRoutes = [
  ['GET', '/api/accounts'], ['POST', '/api/accounts'],
  ['PATCH', `/api/accounts/${ID}`], ['DELETE', `/api/accounts/${ID}`],
  ['GET', '/api/ai-channels'], ['POST', '/api/ai-channels'], ['POST', '/api/ai-channels/test'],
  ['PATCH', `/api/ai-channels/${ID}`], ['DELETE', `/api/ai-channels/${ID}`],
  ['GET', '/api/categories'], ['POST', '/api/categories'],
  ['PATCH', `/api/categories/${ID}`], ['DELETE', `/api/categories/${ID}`],
  ['GET', '/api/transactions'], ['POST', '/api/transactions'], ['POST', '/api/transactions/ocr'],
  ['PATCH', `/api/transactions/${ID}`], ['DELETE', `/api/transactions/${ID}`],
  ['GET', '/api/budgets'], ['POST', '/api/budgets'], ['DELETE', `/api/budgets/${ID}`],
  ['GET', '/api/recurring'], ['POST', '/api/recurring'],
  ['PATCH', `/api/recurring/${ID}`], ['DELETE', `/api/recurring/${ID}`],
  ['POST', '/api/recurring/run'],
  ['GET', '/api/summary'], ['GET', '/api/stats'], ['GET', '/api/export'],
  ['GET', '/api/offline'],
] as const
const publicPaths = ['/api/auth/login', '/api/auth/logout', '/api/auth/session', '/api/health']

async function request(url: string, method = 'GET', body?: unknown, cookie?: string, origin?: string) {
  let text = ''
  const headers: Record<string, string> = {}
  const req = { url, method, body, headers: { host: 'localhost:5199', cookie, origin },
    socket: { remoteAddress: '127.0.0.1' } } as unknown as ApiRequest
  const res = { statusCode: 0, headersSent: false, writableEnded: false,
    setHeader: (name: string, value: unknown) => { headers[name.toLowerCase()] = String(value) },
    end: (chunk: string) => { text = chunk },
  } as unknown as ApiResponse
  await apiHandler(req, res)
  return { status: res.statusCode, body: JSON.parse(text), headers, req }
}

beforeEach(() => {
  vi.stubEnv('APP_ACCESS_KEY', KEY)
  vi.stubEnv('SESSION_SECRET', 's'.repeat(48))
  vi.stubEnv('NODE_ENV', 'test')
  sqlTag.mockReset().mockResolvedValue([])
})
afterEach(() => vi.unstubAllEnvs())

describe('部署入口与原 API URL', () => {
  test.each([...new Set(protectedRoutes.map(([, url]) => url)), ...publicPaths])('%s 保留处理器', (url) => {
    expect(resolveApiRoute(url)?.handler).toBeTypeOf('function')
  })

  test.each(protectedRoutes)('%s %s 保留未登录 401，且不访问数据库', async (method, url) => {
    const response = await request(url, method, {})
    expect(response.status).toBe(401)
    expect(response.body.code).toBe('unauthorized')
    expect(sqlTag).not.toHaveBeenCalled()
  })

  test.each([...new Set(protectedRoutes.map(([, url]) => url)), ...publicPaths])('%s 的未声明 PUT 方法仍返回 405 和 Allow', async (url) => {
    const response = await request(url, 'PUT', {})
    expect(response.status).toBe(405)
    expect(response.body.code).toBe('method_not_allowed')
    expect(response.headers.allow).toBeTruthy()
    expect(sqlTag).not.toHaveBeenCalled()
  })

  test('静态周期执行路径优先于规则 ID 路由', () => {
    expect(resolveApiRoute('/api/recurring/run')?.params).toEqual({})
    expect(resolveApiRoute(`/api/recurring/${ID}`)?.params).toEqual({ id: ID })
    expect(resolveApiRoute('/api/recurring/run')?.handler).not.toBe(resolveApiRoute(`/api/recurring/${ID}`)?.handler)
    expect(resolveApiRoute('/api/transactions/ocr')?.params).toEqual({})
    expect(resolveApiRoute('/api/transactions/ocr')?.handler).not.toBe(resolveApiRoute(`/api/transactions/${ID}`)?.handler)
    expect(resolveApiRoute('/api/ai-channels/test')?.params).toEqual({})
    expect(resolveApiRoute('/api/ai-channels/test')?.handler).not.toBe(resolveApiRoute(`/api/ai-channels/${ID}`)?.handler)
  })

  test('路径 ID 不被同名查询参数或重复参数覆盖', () => {
    const url = `/api/accounts/${ID}?id=${OTHER_ID}&id=spoof`
    const params = resolveApiRoute(url)!.params
    const query = parseApiQuery(url)
    expect(pathId({ params, query })).toBe(ID)
    expect(query.id).toEqual([OTHER_ID, 'spoof'])
  })

  test('查询值正确解码，数组、空值及原型键不影响路由表', () => {
    const query = parseApiQuery('/api/stats?month=2026-10&label=%E4%B8%AD%E6%96%87&empty=&__proto__=x')
    expect(query).toMatchObject({ month: '2026-10', label: '中文', empty: '', __proto__: 'x' })
    expect(query.__proto__).toBe('x')
    expect(Object.getPrototypeOf(query)).toBeNull()
    expect(resolveApiRoute('/api/stats?__route=health')?.handler).toBe(resolveApiRoute('/api/stats')?.handler)
  })

  test.each(['/api', '/api/index', '/api/nope', '/apix/stats', '/api/auth/nope',
    '/api/recurring/run/extra', '/api/_lib/env', '/api/%5Flib/env', '/api/../health',
    '/api/%2e%2e/health', '/api/accounts/one%2Ftwo', '/api/%E0%A4%A', '/api/constructor',
  ])('未知或内部路径 %s 返回 JSON 404，不执行处理器', async (url) => {
    const response = await request(url)
    expect(response.status).toBe(404)
    expect(response.body).toEqual({ error: '接口不存在', code: 'not_found' })
    expect(response.headers['cache-control']).toContain('no-store')
    expect(sqlTag).not.toHaveBeenCalled()
  })

  test('原登录 URL 签发 Cookie，后续会话 URL 可直接使用', async () => {
    const login = await request('/api/auth/login', 'POST', { key: KEY })
    expect(login.status).toBe(200)
    expect(login.headers['set-cookie']).toContain('HttpOnly')
    const cookie = login.headers['set-cookie']!.split(';')[0]
    const session = await request('/api/auth/session', 'GET', undefined, cookie)
    expect(session.status).toBe(200)
    expect(session.body.authenticated).toBe(true)
  })

  test('原异源保护和登录输入错误不变', async () => {
    const origin = await request('/api/auth/login', 'POST', { key: KEY }, undefined, 'https://foreign.example')
    expect(origin.status).toBe(403)
    expect(origin.body.code).toBe('bad_origin')
    const invalid = await request('/api/auth/login', 'POST', { key: '' })
    expect(invalid.status).toBe(400)
    expect(invalid.body.code).toBe('invalid_input')
  })

  test('非法路径 ID 不因合法 query.id 绕过校验', async () => {
    const login = await request('/api/auth/login', 'POST', { key: KEY })
    const cookie = login.headers['set-cookie']!.split(';')[0]
    const response = await request(`/api/transactions/not-a-uuid?id=${ID}`, 'DELETE', undefined, cookie)
    expect(response.status).toBe(400)
    expect(response.body.code).toBe('invalid_id')
    expect(sqlTag).not.toHaveBeenCalled()
  })
})
