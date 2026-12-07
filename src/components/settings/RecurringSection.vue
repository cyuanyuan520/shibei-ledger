<script setup lang="ts">
/** 周期规则列表，展示频率、下次日期与已生成笔数。 */
import { computed, ref, watch } from 'vue'
import { Plus } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { ApiError } from '@/lib/api'
import RecurringSheet from '@/components/RecurringSheet.vue'
import { Button } from '@/components/ui/button'
import { useResource } from '@/composables/useResource'
import { shortDateKey } from '@/lib/date'
import { formatYuan } from '@/lib/money'
import { queries } from '@/lib/queries'
import { describeSchedule } from '@/lib/schedule'
import { resolveIcon } from '@/lib/icons'
import { useLedgerStore } from '@/stores/ledger'
import type { RecurringRuleDto } from '@shared/contracts'

const ledger = useLedgerStore()
const page = useResource(() => queries.recurringRules())

const sheetOpen = ref(false)
const editing = ref<RecurringRuleDto | null>(null)
/** 当前启停请求的规则 ID，用于阻止重复提交。 */
const toggling = ref<string | null>(null)

watch(
  () => ledger.revision,
  () => void page.load(),
  { immediate: true },
)

const rules = computed(() => page.data.value?.rules ?? [])

function open(rule: RecurringRuleDto | null): void {
  editing.value = rule
  sheetOpen.value = true
}

/** 规则变更可能生成流水，须同步刷新账簿数据。 */
function afterChange(): void {
  void page.load()
  ledger.touch()
}

/** 启停请求失败时提示错误，并保留原状态。 */
async function toggle(rule: RecurringRuleDto): Promise<void> {
  toggling.value = rule.id
  try {
    await queries.updateRecurringRule(rule.id, { isActive: !rule.isActive })
    void page.load()
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '操作失败，请重试')
  } finally {
    toggling.value = null
  }
}
</script>

<template>
  <div>
    <div class="px-5 pt-4">
      <div class="flex items-baseline justify-between gap-3">
        <h2 class="font-mono text-[0.9375rem] font-medium text-ink">周期记账</h2>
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
      正在加载规则…
    </p>

    <div v-else-if="rules.length > 0" class="divide-y divide-rule-soft px-5 py-1 pb-4">
      <div v-for="rule in rules" :key="rule.id" class="py-3">
        <button
          type="button"
          class="flex w-full items-baseline justify-between gap-3 text-left transition-colors active:bg-paper-sunk"
          @click="open(rule)"
        >
          <span class="flex min-w-0 items-center gap-2">
            <component
              :is="resolveIcon(rule.categoryIcon)"
              v-if="resolveIcon(rule.categoryIcon)"
              :size="14"
              :stroke-width="1.75"
              class="shrink-0 text-ink-soft"
              aria-hidden="true"
            />
            <span class="truncate text-[0.9375rem]" :class="rule.isActive ? 'text-ink' : 'text-ink-faint'">
              {{ rule.categoryName ?? (rule.kind === 'transfer' ? '转账' : '未分类') }}
              <span v-if="rule.note" class="text-ink-soft"> · {{ rule.note }}</span>
            </span>
          </span>
          <span class="num shrink-0 text-[0.9375rem]" :class="rule.isActive ? 'text-ink' : 'text-ink-faint'">
            {{ rule.kind === 'income' ? '+' : rule.kind === 'expense' ? '\u2212' : '' }}{{ formatYuan(rule.amountCents) }}
          </span>
        </button>

        <div class="mt-1 flex items-baseline justify-between gap-3">
          <p class="machine min-w-0">
            {{ describeSchedule(rule) }}
            ·
            <template v-if="rule.nextOccurrence">下次 {{ shortDateKey(rule.nextOccurrence) }}</template>
            <template v-else-if="!rule.isActive">已停用</template>
            <template v-else>已结束</template>
          </p>
          <button
            type="button"
            class="machine relative shrink-0 underline decoration-rule decoration-1 underline-offset-2 disabled:no-underline after:absolute after:-inset-x-2 after:-inset-y-1.5 after:content-['']"
            :disabled="toggling === rule.id"
            @click="toggle(rule)"
          >
            {{ toggling === rule.id ? '处理中…' : rule.isActive ? '停用' : '重新启用' }}
          </button>
        </div>
      </div>
    </div>

    <p v-else-if="page.initial.value" class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      正在加载规则…
    </p>

    <div v-else-if="rules.length > 0" class="divide-y divide-rule-soft px-5 py-1 pb-4">
      <div v-for="rule in rules" :key="rule.id" class="flex items-start gap-3 py-3">
        <button
          type="button"
          class="min-w-0 flex-1 text-left transition-colors active:bg-paper-sunk"
          @click="open(rule)"
        >
          <span class="flex min-w-0 items-center gap-2">
            <component
              :is="resolveIcon(rule.categoryIcon)"
              v-if="resolveIcon(rule.categoryIcon)"
              :size="14"
              :stroke-width="1.75"
              class="shrink-0 text-ink-soft"
              aria-hidden="true"
            />
            <span class="truncate text-[0.9375rem]" :class="rule.isActive ? 'text-ink' : 'text-ink-faint'">
              {{ rule.categoryName ?? (rule.kind === 'transfer' ? '转账' : '未分类') }}
              <span v-if="rule.note" class="text-ink-soft"> · {{ rule.note }}</span>
            </span>
          </span>
          <span class="machine mt-1 block">
            {{ describeSchedule(rule) }}
            ·
            <template v-if="rule.nextOccurrence">下次 {{ shortDateKey(rule.nextOccurrence) }}</template>
            <template v-else-if="!rule.isActive">已停用</template>
            <template v-else>已结束</template>
            · 已生成 {{ rule.generatedCount }} 笔
          </span>
        </button>

        <span class="flex shrink-0 flex-col items-end gap-1">
          <span class="num text-[0.9375rem]" :class="rule.isActive ? 'text-ink' : 'text-ink-faint'">
            {{ rule.kind === 'income' ? '+' : rule.kind === 'expense' ? '\u2212' : '' }}{{ formatYuan(rule.amountCents) }}
          </span>
          <button
            type="button"
            class="machine relative underline decoration-rule decoration-1 underline-offset-2 disabled:no-underline after:absolute after:-inset-x-2 after:-inset-y-1.5 after:content-['']"
            :disabled="toggling === rule.id"
            @click="toggle(rule)"
          >
            {{ toggling === rule.id ? '处理中…' : rule.isActive ? '停用' : '重新启用' }}
          </button>
        </span>
      </div>
    </div>

    <p v-else class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      暂无规则
    </p>

    <RecurringSheet v-model:open="sheetOpen" :rule="editing" @saved="afterChange" @deleted="afterChange" />
  </div>
</template>
