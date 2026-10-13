<script setup lang="ts">
/** 账户选择面板，展示账户名称与余额。 */
import { Landmark } from '@lucide/vue'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { formatYuanWithSymbol } from '@/lib/money'
import { useLedgerStore } from '@/stores/ledger'

defineProps<{
  open: boolean
  title: string
  selectedId?: string | null
  /** 转账时用来排除另一个账户 —— 转出与转入不能是同一个 */
  excludeId?: string | null
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'select', accountId: string): void
}>()

const ledger = useLedgerStore()

function pick(accountId: string): void {
  emit('select', accountId)
  emit('update:open', false)
}
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent side="bottom" class="gap-0 p-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <SheetHeader class="page-x pt-5 pb-3 text-left">
        <SheetTitle class="font-mono text-[1.0625rem] font-semibold text-ink">
          {{ title }}
        </SheetTitle>
        <SheetDescription class="sr-only">选择一个账户</SheetDescription>
      </SheetHeader>

      <div class="perf"></div>

      <div v-if="ledger.error" class="page-x py-8">
        <p class="text-[0.875rem] alert">{{ ledger.error }}</p>
        <Button variant="outline" class="mt-3" size="sm" @click="ledger.ensure()">
          重试
        </Button>
      </div>

      <p
        v-else-if="ledger.loading && ledger.activeAccounts.length === 0"
        class="page-x py-8 text-[0.875rem] text-ink-faint"
      >
        正在加载账户…
      </p>

      <p
        v-else-if="ledger.activeAccounts.length === 0"
        class="page-x py-8 text-[0.875rem] text-ink-faint"
      >
        暂无可用账户，请在设置中添加。
      </p>

      <ul v-else class="max-h-[60dvh] overflow-y-auto">
        <li v-for="account in ledger.activeAccounts" :key="account.id">
          <button
            type="button"
            class="page-x flex w-full items-baseline gap-3 py-3.5 text-left transition-colors active:bg-paper-sunk"
            :class="[
              account.id === excludeId ? 'opacity-40' : '',
              account.id === selectedId ? 'font-medium' : '',
            ]"
            :disabled="account.id === excludeId"
            @click="pick(account.id)"
          >
            <span class="min-w-0 flex-1 truncate text-[0.9375rem] text-ink">{{ account.name }}</span>
            <span class="num shrink-0 text-[0.8125rem] text-ink-soft">
              {{ formatYuanWithSymbol(account.balanceCents) }}
            </span>
          </button>
        </li>
      </ul>

      <p
        v-if="excludeId"
        class="page-x flex items-center gap-1.5 pt-3 text-[0.75rem] text-ink-faint"
      >
        <Landmark :size="13" :stroke-width="1.6" aria-hidden="true" />
        转出与转入账户不能相同。
      </p>
    </SheetContent>
  </Sheet>
</template>
