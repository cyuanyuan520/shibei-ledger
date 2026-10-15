// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'
import type { ApiRequest, ApiResponse } from '../../server/_lib/route.ts'
import transactions from '../../server/transactions/index.ts'
import offline from '../../server/offline.ts'

const mocks = vi.hoisted(() => ({ values: vi.fn(), returning: vi.fn(), conflict: vi.fn(), load: vi.fn(), page: vi.fn() }))
vi.mock('../../server/_lib/auth.ts', () => ({ requireSession: vi.fn() }))
vi.mock('../../server/_lib/db.ts', () => ({ db: () => ({ insert: () => ({ values: mocks.values }) }) }))
vi.mock('../../server/_lib/queries.ts', () => ({ loadTransaction: mocks.load, loadOfflinePage: mocks.page, loadTransactions: vi.fn() }))

async function request(handler: typeof offline, method: string, body = {}, query = {}) {
  let output = ''
  const res = { statusCode: 0, headersSent: false, writableEnded: false, setHeader: vi.fn(), end: (text: string) => { output = text } }
  await handler({ method, body, query, headers: {} } as ApiRequest, res as unknown as ApiResponse)
  return { status: res.statusCode, body: JSON.parse(output) }
}
const id = '11111111-1111-4111-8111-111111111111'
const input = { id, kind: 'expense', amountCents: 100, occurredOn: '2026-10-15' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.values.mockReturnValue({ onConflictDoNothing: mocks.conflict })
  mocks.conflict.mockReturnValue({ returning: mocks.returning })
  mocks.load.mockResolvedValue(input)
})

test('创建保留客户端 UUID，数据库唯一键防止重试重复插入', async () => {
  mocks.returning.mockResolvedValue([{ id }])
  const result = await request(transactions, 'POST', input)
  expect(result.status).toBe(201)
  expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ id }))
  expect(mocks.conflict).toHaveBeenCalledWith(expect.objectContaining({ target: expect.anything() }))
})

test('UUID 已存在时返回原账目，响应丢失后可安全重试', async () => {
  mocks.returning.mockResolvedValue([])
  const result = await request(transactions, 'POST', input)
  expect(result.status).toBe(200)
  expect(result.body.transaction.id).toBe(id)
})

test('不合法的同步游标在查库前拒绝', async () => {
  const result = await request(offline, 'GET', {}, { after: 'invalid' })
  expect(result.status).toBe(400)
  expect(mocks.page).not.toHaveBeenCalled()
})

test('只读分页返回下一游标和应用时区', async () => {
  mocks.page.mockResolvedValue({ items: [input], next: id })
  const result = await request(offline, 'GET', {}, { after: id })
  expect(result.status).toBe(200)
  expect(mocks.page).toHaveBeenCalledWith(id)
  expect(result.body.next).toBe(id)
  expect(result.body.timeZone).toBeTruthy()
})
