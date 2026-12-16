// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ApiRequest, ApiResponse, Handler } from '../../server/_lib/http.ts'
import listCreateHandler from '../../server/ai-channels/index.ts'
import itemHandler from '../../server/ai-channels/[id].ts'
import testHandler from '../../server/ai-channels/test.ts'

const {
  mockSelect,
  mockInsert,
  mockUpdate,
  mockDelete,
  mockBatch,
  mockRequireAuth,
  mockExtractBill,
} = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
  mockBatch: vi.fn(),
  mockRequireAuth: vi.fn(),
  mockExtractBill: vi.fn(),
}))

vi.mock('../../server/_lib/db.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/db.ts')>(),
  db: () => ({
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
    batch: mockBatch,
  }),
}))

vi.mock('../../server/_lib/auth.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../server/_lib/auth.ts')>(),
  requireSession: mockRequireAuth,
}))

vi.mock('../../server/_lib/ocr-bill.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../server/_lib/ocr-bill.ts')>()
  return {
    ...actual,
    extractBillFromOcr: (...args: Parameters<typeof actual.extractBillFromOcr>) =>
      mockExtractBill(...args),
  }
})

const ID_1 = '11111111-1111-4111-8111-111111111111'
const ID_2 = '22222222-2222-4222-8222-222222222222'

const ROW_1 = {
  id: ID_1,
  name: 'DeepSeek',
  protocol: 'openai-compatible' as const,
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-deepseek-secret-1234',
  model: 'deepseek-chat',
  isActive: true,
  createdAt: new Date('2026-12-09T01:00:00.000Z'),
  updatedAt: new Date('2026-12-09T01:00:00.000Z'),
}

const ROW_2 = {
  id: ID_2,
  name: 'Anthropic',
  protocol: 'anthropic' as const,
  baseUrl: 'https://api.anthropic.com/v1',
  apiKey: 'sk-ant-secret-9876',
  model: 'claude-3-5-haiku-latest',
  isActive: false,
  createdAt: new Date('2026-12-09T02:00:00.000Z'),
  updatedAt: new Date('2026-12-09T02:00:00.000Z'),
}

async function call(
  handler: Handler,
  options: { method?: string; body?: unknown; params?: Record<string, string> },
) {
  let text = ''
  const req = {
    method: options.method ?? 'GET',
    body: options.body,
    params: options.params ?? {},
    query: {},
    headers: { host: 'localhost:5173' },
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as ApiRequest
  const res = {
    statusCode: 0,
    headersSent: false,
    writableEnded: false,
    setHeader: () => {},
    end: (chunk: string) => {
      text = chunk
    },
  } as unknown as ApiResponse
  await handler(req, res)
  return { status: res.statusCode, body: JSON.parse(text) }
}

beforeEach(() => {
  mockSelect.mockReset()
  mockInsert.mockReset()
  mockUpdate.mockReset()
  mockDelete.mockReset()
  mockBatch.mockReset()
  mockExtractBill.mockReset()
  mockRequireAuth.mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AI 渠道接口', () => {
  test('GET /api/ai-channels 返回脱敏后的渠道列表，不泄露明文 API Key', async () => {
    mockSelect.mockReturnValueOnce({
      from: () => ({
        orderBy: async () => [ROW_1, ROW_2],
      }),
    })

    const res = await call(listCreateHandler, { method: 'GET' })
    expect(res.status).toBe(200)
    expect(res.body.channels).toHaveLength(2)
    expect(res.body.channels[0]).toMatchObject({
      id: ID_1,
      name: 'DeepSeek',
      protocol: 'openai-compatible',
      apiKeyPreview: 'sk-d••••1234',
      isActive: true,
    })
    expect(JSON.stringify(res.body)).not.toContain(ROW_1.apiKey)
    expect(JSON.stringify(res.body)).not.toContain(ROW_2.apiKey)
  })

  test('POST /api/ai-channels 首个渠道默认启用并通过 batch 保证单选唯一', async () => {
    mockSelect.mockReturnValueOnce({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    })
    mockUpdate.mockReturnValueOnce({ set: () => ({ where: () => 'deactivate-query' }) })
    mockInsert.mockReturnValueOnce({ values: () => ({ returning: () => 'insert-query' }) })
    mockBatch.mockResolvedValueOnce([[], [ROW_1]])

    const res = await call(listCreateHandler, {
      method: 'POST',
      body: {
        name: 'DeepSeek',
        protocol: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1/',
        apiKey: 'sk-deepseek-secret-1234',
        model: 'deepseek-chat',
      },
    })

    expect(res.status).toBe(201)
    expect(mockBatch).toHaveBeenCalledTimes(1)
    expect(res.body.channel).toMatchObject({
      id: ID_1,
      isActive: true,
      apiKeyPreview: 'sk-d••••1234',
    })
  })

  test('PATCH /api/ai-channels/:id 切换启用渠道时使用 batch 取消旧启用渠道', async () => {
    mockSelect.mockReturnValueOnce({
      from: () => ({
        where: () => ({
          limit: async () => [{ id: ID_2 }],
        }),
      }),
    })
    mockUpdate
      .mockReturnValueOnce({ set: () => ({ where: () => 'deactivate-all' }) })
      .mockReturnValueOnce({ set: () => ({ where: () => ({ returning: () => 'activate-one' }) }) })
    mockBatch.mockResolvedValueOnce([[], [{ ...ROW_2, isActive: true }]])

    const res = await call(itemHandler, {
      method: 'PATCH',
      params: { id: ID_2 },
      body: { isActive: true },
    })

    expect(res.status).toBe(200)
    expect(mockBatch).toHaveBeenCalledTimes(1)
    expect(res.body.channel.id).toBe(ID_2)
    expect(res.body.channel.isActive).toBe(true)
  })

  test('DELETE /api/ai-channels/:id 删除已存在渠道，不存在返回 404', async () => {
    mockSelect.mockReturnValueOnce({
      from: () => ({ where: () => ({ limit: async () => [] }) }),
    })
    const missing = await call(itemHandler, { method: 'DELETE', params: { id: ID_2 } })
    expect(missing.status).toBe(404)
    expect(missing.body.code).toBe('ai_channel_not_found')

    mockSelect.mockReturnValueOnce({
      from: () => ({ where: () => ({ limit: async () => [{ id: ID_2 }] }) }),
    })
    mockDelete.mockReturnValueOnce({ where: async () => {} })
    const deleted = await call(itemHandler, { method: 'DELETE', params: { id: ID_2 } })
    expect(deleted.status).toBe(200)
    expect(deleted.body).toEqual({ ok: true })
  })

  test('POST /api/ai-channels/test 支持按已保存渠道（含覆盖参数）与未保存配置测试账单解析', async () => {
    const sampleParsed = {
      kind: 'expense' as const,
      amountCents: 2850,
      occurredOn: '2026-12-09',
      dateFallback: false,
      merchant: '早安包子铺',
      item: null,
      paymentMethod: '零钱',
      categoryId: 'cat-1',
      categoryName: '餐饮 › 早餐',
      accountId: 'acc-1',
      accountName: '微信钱包',
      toAccountId: null,
      toAccountName: null,
      note: '早安包子铺',
      confidence: 0.95,
    }

    // 1. 按 channelId 测试，允许不重填 apiKey 而覆盖 model
    mockSelect
      .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: async () => [ROW_1] }) }) })
      .mockReturnValueOnce({ from: () => ({ orderBy: async () => [], where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ orderBy: async () => [], where: () => ({ orderBy: async () => [] }) }) })
    mockExtractBill.mockResolvedValueOnce(sampleParsed)

    const savedTest = await call(testHandler, {
      method: 'POST',
      body: {
        channelId: ID_1,
        model: 'deepseek-reasoner',
        ocrText: '早安包子铺 -28.50 零钱',
      },
    })

    expect(savedTest.status).toBe(200)
    expect(savedTest.body.ok).toBe(true)
    expect(savedTest.body.summary).toContain('预览：支出 ¥28.50')
    expect(mockExtractBill).toHaveBeenLastCalledWith(
      expect.objectContaining({ ocrText: '早安包子铺 -28.50 零钱' }),
      expect.objectContaining({
        channel: {
          protocol: 'openai-compatible',
          baseUrl: ROW_1.baseUrl,
          apiKey: ROW_1.apiKey,
          model: 'deepseek-reasoner',
        },
      }),
    )

    // 2. 直接用表单未保存配置测试
    mockSelect
      .mockReturnValueOnce({ from: () => ({ orderBy: async () => [], where: () => ({ orderBy: async () => [] }) }) })
      .mockReturnValueOnce({ from: () => ({ orderBy: async () => [], where: () => ({ orderBy: async () => [] }) }) })
    mockExtractBill.mockResolvedValueOnce(sampleParsed)

    const draftTest = await call(testHandler, {
      method: 'POST',
      body: {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        apiKey: 'sk-ant-new-001',
        model: 'claude-3-5-haiku-latest',
        ocrText: '早安包子铺 -28.50 零钱',
      },
    })

    expect(draftTest.status).toBe(200)
    expect(draftTest.body.ok).toBe(true)
    expect(mockInsert).not.toHaveBeenCalled()
  })
})
