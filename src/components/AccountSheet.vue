<script setup lang="ts">
/**
 * 账户的新建 / 编辑面板。
 *
 * 一个必须解释清楚的字段：**初始余额**。
 *
 * 它不是「账户现在有多少钱」，而是「开始用这本账簿的那一刻，这个账户里有多少钱」。
 * 当前余额 = 初始余额 + 所有流水的影响。把两者混为一谈的后果是：
 * 用户想把余额改对，于是去改初始余额，而流水照旧累加，数字越对越乱。
 * 所以这一栏的说明文字写的是「开始记账时」而不是「当前」。
 */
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
import { ICON_NAMES, resolveIcon } from '@/lib/icons'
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

/** 已有余额时改初始余额会让当前余额跟着变，这个后果要先说清楚 */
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
        <SheetTitle class="font-serif text-[1.0625rem] font-semibold text-ink">
          {{ isEdit ? '编辑账户' : '添加账户' }}
        </SheetTitle>
        <SheetDescription class="sr-only">填写账户名称、类型与启用时的初始余额</SheetDescription>
      </SheetHeader>

      <div class="rule-t"></div>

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
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="value in ACCOUNT_KINDS"
              :key="value"
              type="button"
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
          <div class="grid grid-cols-8 gap-1">
            <button
              v-for="name in ICON_NAMES"
              :key="name"
              type="button"
              class="flex aspect-square items-center justify-center rounded-sm border transition-colors"
              :class="
                icon === name ? 'border-ink bg-paper-sunk text-ink' : 'border-transparent text-ink-faint'
              "
              :aria-label="name"
              @click="icon = name"
            >
              <component :is="resolveIcon(name)" :size="17" :stroke-width="1.6" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div class="page-x mt-5">
          <label class="block pb-1.5 text-[0.8125rem] text-ink-soft" for="account-balance">
            开始记账时这个账户有多少钱
          </label>
          <Input
            id="account-balance"
            v-model="initialBalance"
            inputmode="decimal"
            class="num h-11 rounded-sm border-rule-soft bg-transparent text-[0.9375rem] focus-visible:border-ink focus-visible:ring-0"
          />
          <p class="pt-1.5 text-[0.75rem] leading-relaxed text-ink-faint">
            当前余额 = 这个数 + 之后所有流水的影响。
            <template v-if="balanceWillShift">
              <br />
              <span class="text-danger">
                这个账户已经有 {{ props.account?.transactionCount }} 笔流水，
                改这里会让当前余额随之变动。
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
                信用卡之类的负债账户可以关掉
              </span>
            </span>
            <Switch id="account-networth" v-model="includeInNetWorth" />
          </label>
        </div>

        <div v-if="isEdit" class="page-x mt-6">
          <Button variant="outline" class="w-full" @click="toggleArchived">
            {{ account?.archived ? '恢复这个账户' : '归档这个账户' }}
          </Button>
          <p class="pt-2 text-[0.75rem] leading-relaxed text-ink-faint">
            归档不会删除任何流水，只是让它不再出现在记账时的账户列表里。
          </p>
        </div>
      </div>

      <div class="rule-t mt-5"></div>
      <div class="page-x pt-3">
        <Button class="w-full" size="lg" :disabled="!canSave" @click="save">
          {{ saving ? '正在保存' : isEdit ? '保存修改' : '添加账户' }}
        </Button>
      </div>
    </SheetContent>
  </Sheet>
</template>
