<script setup lang="ts">
/**
 * 账户选择器。
 *
 * 用底部面板而不是下拉框：账户只有几个，但它们各带一个余额，
 * 而下拉框里放两列文字（名字 + 余额）会变得很挤。
 * 面板里可以一行放两栏，用账簿的横线对齐 —— 又是一处「竖着读成一列」的机会。
 */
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
        <SheetTitle class="font-serif text-[1.0625rem] font-semibold text-ink">
          {{ title }}
        </SheetTitle>
        <SheetDescription class="sr-only">选择一个账户</SheetDescription>
      </SheetHeader>

      <div class="rule-t mx-5"></div>

      <!--
        错误态必须排在空态**之前**。
        反过来的话，一次请求失败就会让界面说出「还没有可用账户」这句假话，
        而用户合理的反应是去建一个新账户 —— 于是账簿里多出一个重复账户。
        这条规则适用于所有列表：「没有数据」与「没拿到数据」是两件事。
      -->
      <div v-if="ledger.error" class="page-x py-8">
        <p class="text-[0.875rem] text-danger">{{ ledger.error }}</p>
        <Button variant="outline" class="mt-3" size="sm" @click="ledger.ensure()">
          重新载入
        </Button>
      </div>

      <p
        v-else-if="ledger.loading && ledger.activeAccounts.length === 0"
        class="page-x py-8 text-[0.875rem] text-ink-faint"
      >
        正在载入账户…
      </p>

      <p
        v-else-if="ledger.activeAccounts.length === 0"
        class="page-x py-8 text-[0.875rem] text-ink-faint"
      >
        还没有可用账户。先到「设置」里添加一个。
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
        转出账户已排除在本列表之外。
      </p>
    </SheetContent>
  </Sheet>
</template>
