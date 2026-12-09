<script setup lang="ts">
/** AI 渠道配置列表，支持多渠道管理、单选切换与账单解析测试。 */
import { computed, onMounted, ref } from 'vue'
import { Check, Plus } from '@lucide/vue'
import { toast } from 'vue-sonner'
import AiChannelSheet from '@/components/AiChannelSheet.vue'
import { Button } from '@/components/ui/button'
import { useResource } from '@/composables/useResource'
import { ApiError } from '@/lib/api'
import { queries } from '@/lib/queries'
import { AI_PROTOCOL_LABELS } from '@shared/domain'
import type { AiChannelDto } from '@shared/contracts'

const page = useResource(() => queries.aiChannels())

const sheetOpen = ref(false)
const editing = ref<AiChannelDto | null>(null)
const switchingId = ref<string | null>(null)

onMounted(() => {
  void page.load()
})

const channels = computed(() => page.data.value?.channels ?? [])
const hasActiveChannel = computed(() => channels.value.some((c) => c.isActive))

function open(channel: AiChannelDto | null): void {
  editing.value = channel
  sheetOpen.value = true
}

function afterChange(): void {
  void page.load()
}

async function activate(channel: AiChannelDto): Promise<void> {
  if (channel.isActive || switchingId.value !== null) return
  switchingId.value = channel.id
  try {
    await queries.updateAiChannel(channel.id, { isActive: true })
    await page.load()
    toast.success(`已切换至 ${channel.name}`)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '切换失败，请重试。')
  } finally {
    switchingId.value = null
  }
}
</script>

<template>
  <div>
    <div class="px-5 pt-4">
      <div class="flex items-baseline justify-between gap-3">
        <h2 class="font-mono text-[0.9375rem] font-medium text-ink">AI 渠道</h2>
        <button
          type="button"
          class="-my-2 flex min-h-6 items-center gap-1 py-2 text-[0.75rem] text-ink-soft"
          @click="open(null)"
        >
          <Plus :size="13" :stroke-width="2" aria-hidden="true" />
          添加
        </button>
      </div>
    </div>

    <div class="px-5 pt-3">
      <div class="h-px bg-rule-soft" role="separator" aria-hidden="true" />
    </div>

    <div v-if="page.error.value" class="px-5 py-4">
      <p class="alert text-[0.8125rem]">{{ page.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="page.load()">重试</Button>
    </div>

    <p v-else-if="page.initial.value" class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      正在加载渠道…
    </p>

    <div v-else-if="channels.length > 0" class="divide-y divide-rule-soft px-5 py-1 pb-4">
      <div v-for="channel in channels" :key="channel.id" class="flex items-start justify-between gap-3 py-3">
        <button
          type="button"
          class="min-w-0 flex-1 text-left transition-colors active:bg-paper-sunk"
          @click="open(channel)"
        >
          <span class="flex items-center gap-2">
            <span class="truncate text-[0.9375rem] text-ink">{{ channel.name }}</span>
          </span>
          <span class="machine mt-1 block truncate">
            {{ AI_PROTOCOL_LABELS[channel.protocol] }} · {{ channel.model }} · {{ channel.apiKeyPreview }}
          </span>
        </button>

        <div class="flex shrink-0 items-center gap-3 pt-0.5">
          <span
            v-if="channel.isActive"
            class="inline-flex items-center gap-1 text-[0.75rem] font-medium text-ink"
          >
            <Check :size="13" :stroke-width="2" aria-hidden="true" />
            使用中
          </span>
          <button
            v-else
            type="button"
            class="machine relative underline decoration-rule decoration-1 underline-offset-2 disabled:no-underline after:absolute after:-inset-x-2 after:-inset-y-1.5 after:content-['']"
            :disabled="switchingId !== null"
            @click="activate(channel)"
          >
            {{ switchingId === channel.id ? '切换中…' : '选用' }}
          </button>
        </div>
      </div>
    </div>

    <p v-else class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      暂无渠道，添加后可用于截屏自动记账
    </p>

    <AiChannelSheet
      v-model:open="sheetOpen"
      :channel="editing"
      :has-active-channel="hasActiveChannel"
      @saved="afterChange"
      @deleted="afterChange"
    />
  </div>
</template>
