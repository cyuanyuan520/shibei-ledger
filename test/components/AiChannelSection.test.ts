// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import AiChannelSection from '@/components/settings/AiChannelSection.vue'
import { queries } from '@/lib/queries'
import type { AiChannelDto } from '@shared/contracts'

vi.mock('@/lib/queries', () => ({
  queries: {
    aiChannels: vi.fn(),
    createAiChannel: vi.fn(),
    updateAiChannel: vi.fn(),
    deleteAiChannel: vi.fn(),
    testAiChannel: vi.fn(),
  },
}))

const CHANNEL_1: AiChannelDto = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'DeepSeek',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKeyPreview: 'sk-d••••1234',
  model: 'deepseek-chat',
  isActive: true,
  createdAt: '2026-12-09T01:00:00.000Z',
  updatedAt: '2026-12-09T01:00:00.000Z',
}

const CHANNEL_2: AiChannelDto = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Anthropic',
  protocol: 'anthropic',
  baseUrl: 'https://api.anthropic.com/v1',
  apiKeyPreview: 'sk-a••••9876',
  model: 'claude-3-5-haiku-latest',
  isActive: false,
  createdAt: '2026-12-09T02:00:00.000Z',
  updatedAt: '2026-12-09T02:00:00.000Z',
}

const wrappers: VueWrapper[] = []

beforeEach(() => {
  vi.mocked(queries.aiChannels).mockReset().mockResolvedValue({ channels: [CHANNEL_1, CHANNEL_2] })
  vi.mocked(queries.updateAiChannel).mockReset().mockResolvedValue({
    channel: { ...CHANNEL_2, isActive: true },
  })
  vi.mocked(queries.testAiChannel).mockReset().mockResolvedValue({
    ok: true,
    durationMs: 420,
    summary: '预览：支出 ¥6.50 · 餐饮 › 早餐 · 微信钱包（早安包子铺）',
    parsed: {
      kind: 'expense',
      amountCents: 650,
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
    },
  })
})

afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount())
})

describe('AI 渠道设置区', () => {
  test('展示多渠道列表、脱敏密钥，并支持单选切换启用渠道', async () => {
    const wrapper = mount(AiChannelSection)
    wrappers.push(wrapper)
    await flushPromises()

    expect(wrapper.text()).toContain('DeepSeek')
    expect(wrapper.text()).toContain('OpenAI 兼容 · deepseek-chat · sk-d••••1234')
    expect(wrapper.text()).toContain('使用中')
    expect(wrapper.text()).toContain('Anthropic')
    expect(wrapper.text()).toContain('选用')

    const selectButton = wrapper.findAll('button').find((b) => b.text() === '选用')
    expect(selectButton).toBeDefined()
    await selectButton!.trigger('click')
    await flushPromises()

    expect(queries.updateAiChannel).toHaveBeenCalledWith(CHANNEL_2.id, { isActive: true })
    expect(queries.aiChannels).toHaveBeenCalledTimes(2)
  })
})
