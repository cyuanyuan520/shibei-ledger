// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ApiRequest, ApiResponse } from '../../api/_lib/route.ts'
import handler from '../../api/health.ts'

vi.mock('../../api/_lib/db.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/_lib/db.ts')>(),
  sql: () => async () => [],
}))

async function health(): Promise<{ status: number; body: Record<string, unknown> }> {
  let body = ''
  const res = {
    statusCode: 0,
    headersSent: false,
    writableEnded: false,
    setHeader: vi.fn(),
    end: (chunk: string) => { body = chunk },
  }
  const req = { method: 'GET', url: '/api/health', headers: {} }
  await handler(req as unknown as ApiRequest, res as unknown as ApiResponse)
  return { status: res.statusCode, body: JSON.parse(body) as Record<string, unknown> }
}

function configure(plain: string, legacy: string): void {
  vi.stubEnv('DATABASE_URL', 'postgresql://user:pass@example.test/db')
  vi.stubEnv('SESSION_SECRET', 's'.repeat(48))
  vi.stubEnv('APP_ACCESS_KEY', plain)
  vi.stubEnv('APP_ACCESS_KEY_HASH', legacy)
}

afterEach(() => vi.unstubAllEnvs())

describe('部署自检的访问密钥配置', () => {
  test('只配置明文密钥即可就绪', async () => {
    configure('plain-access-key-0001', '')
    const result = await health()
    expect(result.status).toBe(200)
    expect(result.body.ready).toBe(true)
    expect(result.body.accessConfigured).toBe(true)
    expect(result.body.missingEnvVars).toEqual([])
  })

  test('仅保留旧哈希时仍视为已配置，便于平滑升级', async () => {
    configure('', 'scrypt:16384:8:1:c2FsdHNhbHQ:aGFzaGhhc2hoYXNoaGFzaGhhc2g')
    const result = await health()
    expect(result.status).toBe(200)
    expect(result.body.accessConfigured).toBe(true)
    expect(result.body.missingEnvVars).toEqual([])
  })

  test('两种配置都缺失时报告 APP_ACCESS_KEY，且只报变量名', async () => {
    configure('', '')
    const result = await health()
    expect(result.status).toBe(503)
    expect(result.body.ready).toBe(false)
    expect(result.body.accessConfigured).toBe(false)
    expect(result.body.missingEnvVars).toEqual(['APP_ACCESS_KEY'])
    expect(JSON.stringify(result.body)).not.toContain('scrypt')
  })
})
