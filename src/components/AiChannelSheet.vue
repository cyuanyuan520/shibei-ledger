<script setup lang="ts">
/** AI 渠道编辑与解析测试面板，支持三种协议并允许保存前直接测试。 */
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { ApiError } from '@/lib/api'
import { formatYuanWithSymbol } from '@/lib/money'
import { queries } from '@/lib/queries'
import {
  AI_PROTOCOL_LABELS,
  AI_PROTOCOLS,
  TRANSACTION_KIND_LABELS,
  type AiProtocol,
} from '@shared/domain'
import type { AiChannelDto, AiChannelTestResponse } from '@shared/contracts'

const SAMPLE_OCR_TEXT = [
  '账单详情',
  '早安包子铺',
  '-6.50',
  '交易成功',
  '支付时间 2026-12-09 08:15:22',
  '付款方式 零钱',
].join('\n')

const PROTOCOL_HINTS: Record<AiProtocol, { sdk: string; baseUrlExample: string; modelExample: string }> = {
  'openai-compatible': {
    sdk: '@ai-sdk/openai-compatible',
    baseUrlExample: 'https://api.deepseek.com/v1',
    modelExample: 'deepseek-chat',
  },
  openai: {
    sdk: '@ai-sdk/openai',
    baseUrlExample: 'https://api.openai.com/v1',
    modelExample: 'gpt-4.1-mini',
  },
  anthropic: {
    sdk: '@ai-sdk/anthropic',
    baseUrlExample: 'https://api.anthropic.com/v1',
    modelExample: 'claude-3-5-haiku-latest',
  },
}

const props = defineProps<{
  open: boolean
  channel: AiChannelDto | null
  hasActiveChannel: boolean
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'saved', channel: AiChannelDto): void
  (e: 'deleted', id: string): void
}>()

const name = ref('')
const protocol = ref<AiProtocol>('openai-compatible')
const baseUrl = ref('')
const apiKey = ref('')
const model = ref('')
const isActive = ref(true)

const testText = ref(SAMPLE_OCR_TEXT)
const testing = ref(false)
const testResult = ref<AiChannelTestResponse | null>(null)
const testError = ref<string | null>(null)

const saving = ref(false)
const deleting = ref(false)

const isEdit = computed(() => props.channel !== null)
const protocolHint = computed(() => PROTOCOL_HINTS[protocol.value])

watch(
  () => props.open,
  (open) => {
    if (!open) return
    const channel = props.channel
    testResult.value = null
    testError.value = null
    if (!testText.value.trim()) testText.value = SAMPLE_OCR_TEXT

    if (channel) {
      name.value = channel.name
      protocol.value = channel.protocol
      baseUrl.value = channel.baseUrl
      apiKey.value = ''
      model.value = channel.model
      isActive.value = channel.isActive
    } else {
      name.value = ''
      protocol.value = 'openai-compatible'
      baseUrl.value = ''
      apiKey.value = ''
      model.value = ''
      isActive.value = !props.hasActiveChannel
    }
  },
)

const trimmedName = computed(() => name.value.trim())
const trimmedBaseUrl = computed(() => baseUrl.value.trim())
const trimmedApiKey = computed(() => apiKey.value.trim())
const trimmedModel = computed(() => model.value.trim())
const trimmedTestText = computed(() => testText.value.trim())

const baseUrlValid = computed(() => {
  try {
    const parsed = new URL(trimmedBaseUrl.value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
})

const canTest = computed(() => {
  if (testing.value || saving.value || deleting.value) return false
  if (!baseUrlValid.value || !trimmedModel.value || !trimmedTestText.value) return false
  return isEdit.value || trimmedApiKey.value.length > 0
})

const canSave = computed(() => {
  if (saving.value || deleting.value) return false
  if (!trimmedName.value || !baseUrlValid.value || !trimmedModel.value) return false
  return isEdit.value || trimmedApiKey.value.length > 0
})

async function runTest(): Promise<void> {
  if (!canTest.value) return
  testing.value = true
  testResult.value = null
  testError.value = null

  try {
    const result = await queries.testAiChannel({
      channelId: props.channel?.id,
      protocol: protocol.value,
      baseUrl: trimmedBaseUrl.value,
      apiKey: trimmedApiKey.value || undefined,
      model: trimmedModel.value,
      ocrText: trimmedTestText.value,
    })
    testResult.value = result
  } catch (err) {
    testError.value = err instanceof ApiError ? err.message : '测试失败，请稍后重试。'
  } finally {
    testing.value = false
  }
}

async function save(): Promise<void> {
  if (!canSave.value) return
  saving.value = true

  try {
    if (props.channel) {
      const { channel } = await queries.updateAiChannel(props.channel.id, {
        name: trimmedName.value,
        protocol: protocol.value,
        baseUrl: trimmedBaseUrl.value,
        apiKey: trimmedApiKey.value || undefined,
        model: trimmedModel.value,
        isActive: isActive.value,
      })
      toast.success('已保存')
      emit('saved', channel)
    } else {
      const { channel } = await queries.createAiChannel({
        name: trimmedName.value,
        protocol: protocol.value,
        baseUrl: trimmedBaseUrl.value,
        apiKey: trimmedApiKey.value,
        model: trimmedModel.value,
        isActive: isActive.value,
      })
      toast.success('已添加')
      emit('saved', channel)
    }
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}

async function remove(): Promise<void> {
  if (!props.channel || deleting.value || saving.value) return
  deleting.value = true
  try {
    await queries.deleteAiChannel(props.channel.id)
    toast.success('已删除')
    emit('deleted', props.channel.id)
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '删除失败，请稍后重试。')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent side="bottom" class="gap-0 p-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <SheetHeader class="page-x pt-5 pb-3 text-left">
        <SheetTitle class="font-mono text-[1.0625rem] font-semibold text-ink">
          {{ isEdit ? '编辑 AI 渠道' : '添加 AI 渠道' }}
        </SheetTitle>
        <SheetDescription class="sr-only">配置协议、Base URL、API Key 与模型并测试账单解析</SheetDescription>
      </SheetHeader>

      <div class="perf"></div>

      <div class="max-h-[68dvh] overflow-y-auto pb-5">
        <div class="page-x">
          <label class="block pt-4 pb-1.5 text-[0.8125rem] text-ink-soft" for="ai-channel-name">名称</label>
          <Input
            id="ai-channel-name"
            v-model="name"
            maxlength="40"
            placeholder="如：DeepSeek"
            class="h-11 rounded-sm border-rule-soft bg-transparent text-[0.9375rem] focus-visible:border-ink focus-visible:ring-0"
          />
        </div>

        <div class="page-x mt-5">
          <p class="pb-2 text-[0.8125rem] text-ink-soft">协议</p>
          <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="AI 协议">
            <button
              v-for="value in AI_PROTOCOLS"
              :key="value"
              type="button"
              role="radio"
              :aria-checked="protocol === value"
              class="rounded-sm border px-3 py-1.5 text-[0.8125rem] transition-colors"
              :class="
                protocol === value
                  ? 'border-ink bg-paper-sunk text-ink'
                  : 'border-rule-soft text-ink-soft'
              "
              @click="protocol = value"
            >
              {{ AI_PROTOCOL_LABELS[value] }}
            </button>
          </div>
          <p class="num pt-1.5 text-[0.75rem] text-ink-faint">
            使用 {{ protocolHint.sdk }}
          </p>
        </div>

        <div class="page-x mt-5">
          <label class="block pb-1.5 text-[0.8125rem] text-ink-soft" for="ai-channel-baseurl">Base URL</label>
          <Input
            id="ai-channel-baseurl"
            v-model="baseUrl"
            type="url"
            autocomplete="off"
            spellcheck="false"
            :placeholder="protocolHint.baseUrlExample"
            class="num h-11 rounded-sm border-rule-soft bg-transparent text-[0.875rem] focus-visible:border-ink focus-visible:ring-0"
          />
          <p v-if="trimmedBaseUrl && !baseUrlValid" class="alert pt-1.5 text-[0.75rem]">
            请输入以 http:// 或 https:// 开头的地址
          </p>
        </div>

        <div class="page-x mt-5">
          <label class="block pb-1.5 text-[0.8125rem] text-ink-soft" for="ai-channel-apikey">API Key</label>
          <Input
            id="ai-channel-apikey"
            v-model="apiKey"
            type="password"
            autocomplete="new-password"
            spellcheck="false"
            :placeholder="isEdit && channel ? `留空保持现有密钥（${channel.apiKeyPreview}）` : '请输入 API Key'"
            class="num h-11 rounded-sm border-rule-soft bg-transparent text-[0.875rem] focus-visible:border-ink focus-visible:ring-0"
          />
        </div>

        <div class="page-x mt-5">
          <label class="block pb-1.5 text-[0.8125rem] text-ink-soft" for="ai-channel-model">模型</label>
          <Input
            id="ai-channel-model"
            v-model="model"
            autocomplete="off"
            spellcheck="false"
            :placeholder="`如：${protocolHint.modelExample}`"
            class="num h-11 rounded-sm border-rule-soft bg-transparent text-[0.875rem] focus-visible:border-ink focus-visible:ring-0"
          />
        </div>

        <div class="page-x mt-5">
          <label class="flex items-center justify-between gap-4" for="ai-channel-active">
            <span>
              <span class="block text-[0.9375rem] text-ink">设为当前使用</span>
              <span class="mt-0.5 block text-[0.75rem] text-ink-faint">
                同一时刻仅启用一个渠道，保存后自动切换
              </span>
            </span>
            <Switch id="ai-channel-active" v-model="isActive" />
          </label>
        </div>

        <!-- 渠道测试 -->
        <div class="page-x mt-6 border-t border-dashed border-rule-soft pt-5">
          <div class="flex items-baseline justify-between gap-3 pb-1.5">
            <label class="text-[0.8125rem] text-ink-soft" for="ai-channel-test-text">账单解析测试</label>
            <button
              type="button"
              class="machine underline decoration-rule decoration-1 underline-offset-2"
              @click="testText = SAMPLE_OCR_TEXT"
            >
              填入示例
            </button>
          </div>
          <Textarea
            id="ai-channel-test-text"
            v-model="testText"
            rows="4"
            placeholder="粘贴一段微信或支付宝账单截图提取的文本"
            class="rounded-sm border-rule-soft bg-transparent text-[0.8125rem] leading-relaxed focus-visible:border-ink focus-visible:ring-0"
          />
          <Button
            variant="outline"
            class="mt-2.5 w-full"
            :disabled="!canTest"
            @click="runTest"
          >
            {{ testing ? '正在解析测试…' : '测试生成账单' }}
          </Button>

          <p v-if="testError" class="alert mt-3 text-[0.8125rem] leading-relaxed">
            {{ testError }}
          </p>

          <div v-else-if="testResult" class="mt-3 rounded-sm border border-rule-soft bg-paper-sunk px-3.5 py-3">
            <div class="flex items-baseline justify-between gap-2">
              <p class="text-[0.8125rem] font-medium text-ink">解析成功</p>
              <span class="num text-[0.75rem] text-ink-faint">{{ testResult.durationMs }} ms</span>
            </div>
            <p class="mt-1.5 text-[0.8125rem] leading-relaxed text-ink">
              {{ testResult.summary }}
            </p>
            <dl class="mt-2.5 space-y-1 border-t border-dashed border-rule-soft pt-2 text-[0.75rem]">
              <div class="flex justify-between gap-3">
                <dt class="text-ink-faint">类型 / 金额</dt>
                <dd class="num text-ink">
                  {{ TRANSACTION_KIND_LABELS[testResult.parsed.kind] }} {{ formatYuanWithSymbol(testResult.parsed.amountCents) }}
                </dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="text-ink-faint">日期</dt>
                <dd class="num text-ink">{{ testResult.parsed.occurredOn }}</dd>
              </div>
              <div v-if="testResult.parsed.categoryName" class="flex justify-between gap-3">
                <dt class="text-ink-faint">分类</dt>
                <dd class="text-ink">{{ testResult.parsed.categoryName }}</dd>
              </div>
              <div v-if="testResult.parsed.accountName" class="flex justify-between gap-3">
                <dt class="text-ink-faint">账户</dt>
                <dd class="text-ink">{{ testResult.parsed.accountName }}</dd>
              </div>
              <div v-if="testResult.parsed.note" class="flex justify-between gap-3">
                <dt class="text-ink-faint">备注</dt>
                <dd class="truncate text-ink">{{ testResult.parsed.note }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <div class="perf"></div>
      <div class="page-x flex gap-2 pt-3">
        <Button
          v-if="isEdit"
          variant="destructive"
          size="lg"
          class="flex-1"
          :disabled="saving || deleting"
          @click="remove"
        >
          {{ deleting ? '删除中…' : '删除' }}
        </Button>
        <Button
          size="lg"
          :class="isEdit ? 'flex-[2]' : 'w-full'"
          :disabled="!canSave"
          @click="save"
        >
          {{ saving ? '正在保存' : isEdit ? '保存修改' : '添加渠道' }}
        </Button>
      </div>
    </SheetContent>
  </Sheet>
</template>
