<script setup lang="ts">
/** 账户编辑面板。当前余额由初始余额与流水共同计算。 */
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { ApiError } from '@/lib/api'
import { ICON_LABELS, ICON_NAMES, resolveIcon } from '@/lib/icons'
import { centsToInputValue, formatYuanWithSymbol, parseYuanToCents } from '@/lib/money'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'
import { ACCOUNT_KIND_LABELS, ACCOUNT_KINDS, type AccountKind } from '@shared/domain'
import type { AccountDto } from '@shared/contracts'

const props = defineProps<{ open: boolean; account: AccountDto | null }>()
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>()

const ledger = useLedgerStore()

const name = ref('')
const kind = ref<AccountKind>('cash')
const icon = ref('Wallet')
const initialBalance = ref('')
const includeInNetWorth = ref(true)
const saving = ref(false)

const isEdit = computed(() => props.account !== null)

watch(
  () => props.open,
  (open) => {
    if (!open) return
    const account = props.account
    if (account) {
      name.value = account.name
      kind.value = account.kind
      icon.value = account.icon
      initialBalance.value = centsToInputValue(account.initialBalanceCents)
      includeInNetWorth.value = account.includeInNetWorth
    } else {
      name.value = ''
      kind.value = 'cash'
      icon.value = 'Wallet'
      initialBalance.value = '0.00'
      includeInNetWorth.value = true
    }
  },
)

const trimmedName = computed(() => name.value.trim())
const balanceCents = computed(() => parseYuanToCents(initialBalance.value))

const canSave = computed(
  () => trimmedName.value.length > 0 && balanceCents.value !== null && !saving.value,
)

/** 修改初始余额会改变当前余额，已有流水时须提示。 */
const balanceWillShift = computed(
  () => isEdit.value && props.account?.transactionCount !== undefined && props.account.transactionCount > 0,
)

async function save(): Promise<void> {
  if (!canSave.value || balanceCents.value === null) return
  saving.value = true

  try {
    if (props.account) {
      await queries.updateAccount(props.account.id, {
        name: trimmedName.value,
        kind: kind.value,
        icon: icon.value,
        initialBalanceCents: balanceCents.value,
        includeInNetWorth: includeInNetWorth.value,
      })
      toast.success('已保存')
    } else {
      await queries.createAccount({
        name: trimmedName.value,
        kind: kind.value,
        icon: icon.value,
        initialBalanceCents: balanceCents.value,
        includeInNetWorth: includeInNetWorth.value,
      })
      toast.success('已添加')
    }
    // 保存后重新读取账户合计，保持本地状态与服务端一致。
    await ledger.refresh()
    ledger.touch()
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}

async function toggleArchived(): Promise<void> {
  if (!props.account) return
  try {
    await queries.updateAccount(props.account.id, { archived: !props.account.archived })
    await ledger.refresh()
    ledger.touch()
    toast.success(props.account.archived ? '已恢复' : '已归档')
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '操作失败，请稍后重试。')
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent side="bottom" class="gap-0 p-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <SheetHeader class="page-x pt-5 pb-3 text-left">
        <SheetTitle class="font-mono text-[1.0625rem] font-semibold text-ink">
          {{ isEdit ? '编辑账户' : '添加账户' }}
        </SheetTitle>
        <SheetDescription class="sr-only">填写账户名称、类型与启用时的初始余额</SheetDescription>
      </SheetHeader>

      <div class="perf"></div>

      <div class="max-h-[64dvh] overflow-y-auto">
        <div class="page-x">
          <label class="block pt-4 pb-1.5 text-[0.8125rem] text-ink-soft" for="account-name">名称</label>
          <Input
            id="account-name"
            v-model="name"
            maxlength="20"
            placeholder="如：工资卡"
            class="h-11 rounded-sm border-rule-soft bg-transparent text-[0.9375rem] focus-visible:border-ink focus-visible:ring-0"
          />
        </div>

        <div class="page-x mt-5">
          <p class="pb-2 text-[0.8125rem] text-ink-soft">类型</p>
          <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="账户类型">
            <button
              v-for="value in ACCOUNT_KINDS"
              :key="value"
              type="button"
              role="radio"
              :aria-checked="kind === value"
              class="rounded-sm border px-3 py-1.5 text-[0.8125rem] transition-colors"
              :class="
                kind === value
                  ? 'border-ink bg-paper-sunk text-ink'
                  : 'border-rule-soft text-ink-soft'
              "
              @click="kind = value"
            >
              {{ ACCOUNT_KIND_LABELS[value] }}
            </button>
          </div>
        </div>

        <div class="page-x mt-5">
          <p class="pb-2 text-[0.8125rem] text-ink-soft">图标</p>
          <!-- 可访问名用中文（ICON_LABELS），不能用 lucide 的英文标识 -->
          <div class="grid grid-cols-8 gap-1" role="radiogroup" aria-label="图标">
            <button
              v-for="item in ICON_NAMES"
              :key="item"
              type="button"
              role="radio"
              :aria-checked="icon === item"
              :aria-label="ICON_LABELS[item]"
              class="flex aspect-square items-center justify-center rounded-sm border transition-colors"
              :class="
                icon === item ? 'border-ink bg-paper-sunk text-ink' : 'border-transparent text-ink-faint'
              "
              @click="icon = item"
            >
              <component :is="resolveIcon(item)" :size="17" :stroke-width="1.6" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div class="page-x mt-5">
          <label class="block pb-1.5 text-[0.8125rem] text-ink-soft" for="account-balance">
            初始余额（开始记账时）
          </label>
          <Input
            id="account-balance"
            v-model="initialBalance"
            inputmode="decimal"
            class="num h-11 rounded-sm border-rule-soft bg-transparent text-[0.9375rem] focus-visible:border-ink focus-visible:ring-0"
          />
          <p class="pt-1.5 text-[0.75rem] leading-relaxed text-ink-faint">
            当前余额 = 初始余额 + 流水变动。
            <template v-if="balanceWillShift">
              <br />
              <span class="alert">
                已有 {{ props.account?.transactionCount }} 笔流水，修改初始余额会改变当前余额。
              </span>
            </template>
          </p>
          <p v-if="isEdit && account" class="num pt-1.5 text-[0.75rem] text-ink-soft">
            当前余额 {{ formatYuanWithSymbol(account.balanceCents) }}
          </p>
        </div>

        <div class="page-x mt-5">
          <label class="flex items-center justify-between gap-4" for="account-networth">
            <span>
              <span class="block text-[0.9375rem] text-ink">计入净资产</span>
              <span class="mt-0.5 block text-[0.75rem] text-ink-faint">
                关闭后，此账户余额不计入净资产
              </span>
            </span>
            <Switch id="account-networth" v-model="includeInNetWorth" />
          </label>
        </div>

        <div v-if="isEdit" class="page-x mt-6">
          <Button variant="outline" class="w-full" @click="toggleArchived">
            {{ account?.archived ? '恢复账户' : '归档账户' }}
          </Button>
          <p class="pt-2 text-[0.75rem] leading-relaxed text-ink-faint">
            归档后不可选用，历史流水保留，可随时恢复。
          </p>
        </div>
      </div>

      <div class="perf"></div>
      <div class="page-x pt-3">
        <Button class="w-full" size="lg" :disabled="!canSave" @click="save">
          {{ saving ? '正在保存' : isEdit ? '保存修改' : '添加账户' }}
        </Button>
      </div>
    </SheetContent>
  </Sheet>
</template>
