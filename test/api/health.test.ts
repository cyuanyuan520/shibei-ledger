// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ApiRequest, ApiResponse } from '../../server/_lib/route.ts'
import handler from '../../server/health.ts'

vi.mock('../../server/_lib/db.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/db.ts')>(),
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

/** 默认给出除访问密钥以外的必需配置。 */
function configure(plain: string): void {
  vi.stubEnv('DATABASE_URL', 'postgresql://user:pass@example.test/db')
  vi.stubEnv('SESSION_SECRET', 's'.repeat(48))
  vi.stubEnv('APP_ACCESS_KEY', plain)
}

afterEach(() => vi.unstubAllEnvs())

describe('部署自检的访问密钥配置', () => {
  test('配置齐全时报告已就绪', async () => {
    configure('plain-access-key-0001')
    const result = await health()
    expect(result.status).toBe(200)
    expect(result.body.ready).toBe(true)
    expect(result.body.accessConfigured).toBe(true)
    expect(result.body.missingEnvVars).toEqual([])
  })

  test('缺少访问密钥时报告变量名，且响应只包含名字', async () => {
    configure('')
    const result = await health()
    expect(result.status).toBe(503)
    expect(result.body.ready).toBe(false)
    expect(result.body.accessConfigured).toBe(false)
    expect(result.body.missingEnvVars).toEqual(['APP_ACCESS_KEY'])
    expect(JSON.stringify(result.body)).not.toContain('ACCESS_KEY=')
  })
})
