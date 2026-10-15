<script setup lang="ts">
/** 账目编辑面板，金额、分类、账户与日期分栏显示。 */
import { ChevronRight, Trash2 } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import AccountPicker from '@/components/AccountPicker.vue'
import CategoryPicker from '@/components/CategoryPicker.vue'
import DateField from '@/components/DateField.vue'
import NumberPad from '@/components/NumberPad.vue'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { online } from '@/lib/offline'
import { vAmountChange } from '@/lib/motion'
import { toDateKey } from '@/lib/date'
import { centsToInputValue, parseYuanToCents, sanitizeAmountInput } from '@/lib/money'
import { queries } from '@/lib/queries'
import { useTxnSheet } from '@/composables/useTxnSheet'
import { useLedgerStore } from '@/stores/ledger'
import type { TransactionKind } from '@shared/domain'

const { open, editing } = useTxnSheet()
const ledger = useLedgerStore()

const kind = ref<TransactionKind>('expense')
const amountInput = ref('')
const categoryId = ref<string | null>(null)
const accountId = ref<string | null>(null)
const toAccountId = ref<string | null>(null)
const occurredOn = ref(toDateKey(new Date()))
const note = ref('')

const saving = ref(false)
const confirmingDelete = ref(false)
const blockedDialogOpen = ref(false)

const categoryPickerOpen = ref(false)
const accountPickerOpen = ref(false)
const transferPickerOpen = ref(false)

const KINDS: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
]

/** 缓存上次使用的账户；账户不可用时回退到首个可选账户。 */
const LAST_ACCOUNT_KEY = 'shibei:last-account'

function readLastAccountId(): string | null {
  try {
    const stored = localStorage.getItem(LAST_ACCOUNT_KEY)
    if (stored === null) return null
    return ledger.activeAccounts.some((account) => account.id === stored) ? stored : null
  } catch {
    // 存储不可用时不影响记账。
    return null
  }
}

function rememberAccountId(id: string): void {
  try {
    localStorage.setItem(LAST_ACCOUNT_KEY, id)
  } catch {
    /* 同上 */
  }
}

// 打开时初始化

watch(open, (isOpen) => {
  // 子面板是平级节点，关闭主面板时须同步关闭，避免残留。
  if (!isOpen) {
    categoryPickerOpen.value = false
    accountPickerOpen.value = false
    transferPickerOpen.value = false
    confirmingDelete.value = false
    blockedDialogOpen.value = false
    return
  }

  if (editing.value) {
    const txn = editing.value
    kind.value = txn.kind
    amountInput.value = centsToInputValue(txn.amountCents)
    categoryId.value = txn.categoryId
    accountId.value = txn.accountId
    toAccountId.value = txn.toAccountId
    occurredOn.value = txn.occurredOn
    note.value = txn.note
    void ledger.ensure()
    return
  }

  kind.value = 'expense'
  amountInput.value = ''
  categoryId.value = null
  toAccountId.value = null
  occurredOn.value = toDateKey(new Date())
  note.value = ''

  // 先取一次。数据已经加载好时它就是同步可用的，界面不会闪一下「未选择」。
  accountId.value = readLastAccountId() ?? ledger.activeAccounts[0]?.id ?? null

  // 账户加载后仅补齐未选择的默认值，不覆盖用户选择。
  void ledger.ensure().then(() => {
    if (open.value && accountId.value === null) {
      accountId.value = readLastAccountId() ?? ledger.activeAccounts[0]?.id ?? null
    }
  })
})

/** 支出与收入切换时清空不匹配的分类；转账提交时不携带分类。 */
watch(kind, (next, previous) => {
  const isCategoryKind = (value: TransactionKind) => value !== 'transfer'
  if (isCategoryKind(next) && isCategoryKind(previous) && next !== previous) {
    categoryId.value = null
  }
})

// 金额

function onPadInput(value: string): void {
  if (value === '__clear__') {
    amountInput.value = ''
    return
  }
  if (value === '__backspace__') {
    amountInput.value = amountInput.value.slice(0, -1)
    return
  }

  const raw = amountInput.value + value
  // 以小数点开头时补一个 0，否则会显示成一个孤零零的「.」
  amountInput.value = sanitizeAmountInput(raw.startsWith('.') ? `0${raw}` : raw)
}

const amountCents = computed(() => parseYuanToCents(amountInput.value) ?? 0)
const amountDisplay = computed(() => (amountInput.value === '' ? '0.00' : amountInput.value))
const amountEmpty = computed(() => amountInput.value === '' || amountCents.value === 0)

// 分类显示

const selectedCategory = computed(() =>
  categoryId.value === null ? null : (ledger.categoryById.get(categoryId.value) ?? null),
)

const categoryPath = computed(() => {
  const category = selectedCategory.value
  if (!category) return null
  if (category.parentId === null) return category.name
  const parent = ledger.categoryById.get(category.parentId)
  return parent ? `${parent.name} › ${category.name}` : category.name
})

// 账户显示

const accountName = computed(() =>
  accountId.value === null ? null : (ledger.accountById.get(accountId.value)?.name ?? null),
)

const toAccountName = computed(() =>
  toAccountId.value === null ? null : (ledger.accountById.get(toAccountId.value)?.name ?? null),
)

function onTransferOutPicked(id: string): void {
  accountId.value = id
  // 转出改成转入账户时，把转入清掉而不是让它变成一个相等的非法值
  if (toAccountId.value === id) toAccountId.value = null
}

function onTransferInPicked(id: string): void {
  toAccountId.value = id
  if (accountId.value === id) accountId.value = null
}

// 可提交性

/** 支出与收入须选择分类，确保统计与预算归属明确。 */
const canSave = computed(() => {
  if (amountCents.value <= 0) return false
  if (kind.value === 'transfer') {
    return (
      accountId.value !== null && toAccountId.value !== null && accountId.value !== toAccountId.value
    )
  }
  return categoryId.value !== null
})

/** 提交被拦下的原因，改由弹窗说明。 */
const blockedReason = computed(() => {
  if (kind.value === 'transfer') {
    if (!toAccountName.value) return '转账需要选择转入账户。'
    if (accountId.value === toAccountId.value) return '转出与转入不能是同一个账户。'
  }
  return null
})

/** 有原因可说明时按钮保持可点，点击后弹窗说明。 */
const saveDisabled = computed(
  () => saving.value || (!canSave.value && blockedReason.value === null),
)

// 提交

async function save(): Promise<void> {
  if (saving.value) return
  if (!canSave.value) {
    if (blockedReason.value !== null) blockedDialogOpen.value = true
    return
  }
  saving.value = true

  const payload = {
    kind: kind.value,
    amountCents: amountCents.value,
    occurredOn: occurredOn.value,
    categoryId: kind.value === 'transfer' ? null : categoryId.value,
    accountId: accountId.value,
    toAccountId: kind.value === 'transfer' ? toAccountId.value : null,
    note: note.value.trim(),
  }

  try {
    if (editing.value) {
      // 编辑不允许更改类型，服务端 PATCH 同样限制。
      await queries.updateTransaction(editing.value.id, {
        amountCents: payload.amountCents,
        occurredOn: payload.occurredOn,
        categoryId: payload.categoryId,
        accountId: payload.accountId,
        toAccountId: payload.toAccountId,
        note: payload.note,
      })
      toast.success(online.value ? '已修改' : '已修改，联网后同步')
    } else {
      await queries.createTransaction(payload)
      toast.success(online.value ? '已记下' : '已记下，联网后同步')
    }

    ledger.touch()
    if (accountId.value !== null) rememberAccountId(accountId.value)
    open.value = false
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}

async function remove(): Promise<void> {
  if (!editing.value) return
  saving.value = true
  try {
    await queries.deleteTransaction(editing.value.id)
    toast.success('已删除')
    ledger.touch()
    confirmingDelete.value = false
    open.value = false
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '删除失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="open = $event">
    <SheetContent
      side="bottom"
      class="flex flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)]"
    >
      <SheetHeader class="px-5 pt-4 pb-0 pr-14 text-left">
        <SheetTitle class="sr-only">{{ editing ? '修改这笔' : '记一笔' }}</SheetTitle>
        <SheetDescription class="sr-only">填写金额与分类，然后保存到账簿</SheetDescription>

        <SegmentedControl v-if="!editing" v-model="kind" :options="KINDS" label="记账类型" id-prefix="txn" />

        <p v-else class="pb-2 font-mono text-[0.875rem] tracking-wide text-ink">
          修改{{ KINDS.find((k) => k.value === kind)?.label }}
          <span class="ml-2 text-[0.75rem] tracking-normal text-ink-faint">不可改类型</span>
        </p>
      </SheetHeader>

      <!-- 分录行：事由在左，金额在右-->
      <div class="px-5 pt-1">
        <div class="flex items-baseline justify-between gap-4">
          <!-- 支出 / 收入：选分类 -->
          <button
            v-if="kind !== 'transfer'"
            type="button"
            class="flex min-w-0 items-baseline gap-1 pb-1.5 text-left"
            @click="categoryPickerOpen = true"
          >
            <span
              class="truncate text-[1rem]"
              :class="categoryPath ? 'text-ink' : 'text-ink-faint'"
            >
              {{ categoryPath ?? '选择分类' }}
            </span>
            <ChevronRight
              :size="14"
              :stroke-width="2"
              class="shrink-0 text-ink-faint"
              aria-hidden="true"
            />
          </button>

          <!-- 转账：选转出账户 -->
          <button
            v-else
            type="button"
            class="flex min-w-0 items-baseline gap-1 pb-1.5 text-left"
            @click="accountPickerOpen = true"
          >
            <span class="truncate text-[1rem]" :class="accountName ? 'text-ink' : 'text-ink-faint'">
              {{ accountName ?? '选择转出账户' }}
            </span>
            <ChevronRight
              :size="14"
              :stroke-width="2"
              class="shrink-0 text-ink-faint"
              aria-hidden="true"
            />
          </button>

          <span
            v-amount-change="amountDisplay"
            class="num shrink-0 text-[2rem] leading-none font-medium tracking-tight"
            :class="amountEmpty ? 'text-ink-faint' : 'text-ink'"
            aria-live="polite"
            :aria-label="`金额 ${amountDisplay} 元`"
          >
            {{ amountDisplay }}
          </span>
        </div>

        <div class="perf mt-3"></div>

        <input
          v-model="note"
          type="text"
          maxlength="60"
          placeholder="备注"
          aria-label="备注"
          class="w-full bg-transparent py-2.5 text-base text-ink placeholder:text-ink-faint focus-visible:shadow-[inset_0_-2px_0_var(--ink)] focus-visible:outline-none"
          @keydown.enter="save"
        />
      </div>

      <!-- 字段：标签在上、值在下-->
      <div class="grid grid-cols-2 border-t border-rule-soft">
        <button
          type="button"
          class="border-r border-rule-soft px-5 py-2.5 text-left transition-colors active:bg-paper-sunk"
          @click="accountPickerOpen = true"
        >
          <span class="receipt-label block">
            {{ kind === 'transfer' ? '转出' : '账户' }}
          </span>
          <span
            class="mt-1 block truncate text-[0.9375rem] leading-snug"
            :class="accountName ? 'text-ink' : 'text-ink-faint'"
          >
            {{ accountName ?? '未选择' }}
          </span>
        </button>

        <div class="px-5 py-2.5" :class="kind === 'transfer' ? 'border-r border-rule-soft' : ''">
          <span class="receipt-label block">日期</span>
          <div class="mt-1">
            <DateField v-model="occurredOn" />
          </div>
        </div>

        <button
          v-if="kind === 'transfer'"
          type="button"
          class="col-span-2 border-t border-rule-soft px-5 py-2.5 text-left transition-colors active:bg-paper-sunk"
          @click="transferPickerOpen = true"
        >
          <span class="receipt-label block">转入</span>
          <span
            class="mt-1 block truncate text-[0.9375rem] leading-snug"
            :class="toAccountName ? 'text-ink' : 'text-ink-faint'"
          >
            {{ toAccountName ?? '选择转入账户' }}
          </span>
        </button>
      </div>

      <!-- 收银机键盘-->
      <NumberPad @input="onPadInput" />

      <!-- 提交：黑块白字-->
      <div class="flex items-center gap-2 border-t border-ink px-5 py-3">
        <Button
          v-if="editing"
          variant="ghost"
          size="icon"
          class="shrink-0 text-ink"
          aria-label="删除这一笔"
          @click="confirmingDelete = true"
        >
          <Trash2 :size="18" :stroke-width="1.75" aria-hidden="true" />
        </Button>

        <Button class="flex-1" size="lg" :disabled="saveDisabled" @click="save">
          {{ saving ? '正在保存' : editing ? '保存修改' : '记下这笔' }}
        </Button>
      </div>
    </SheetContent>
  </Sheet>

  <CategoryPicker
    v-model:open="categoryPickerOpen"
    :kind="kind === 'income' ? 'income' : 'expense'"
    :selected-id="categoryId"
    @select="categoryId = $event"
  />

  <AccountPicker
    v-model:open="accountPickerOpen"
    :title="kind === 'transfer' ? '选择转出账户' : '选择账户'"
    :selected-id="accountId"
    @select="kind === 'transfer' ? onTransferOutPicked($event) : (accountId = $event)"
  />

  <AccountPicker
    v-model:open="transferPickerOpen"
    title="选择转入账户"
    :selected-id="toAccountId"
    :exclude-id="accountId"
    @select="onTransferInPicked"
  />

  <Dialog v-model:open="confirmingDelete">
    <DialogContent class="max-w-[20rem]">
      <DialogHeader>
        <DialogTitle class="font-mono font-medium">删除这一笔？</DialogTitle>
        <DialogDescription class="text-[0.875rem] leading-relaxed text-ink-soft">
          删除后不可恢复，相关账户的余额会随之调整。
        </DialogDescription>
      </DialogHeader>
      <DialogFooter class="flex-row justify-end gap-2">
        <Button variant="outline" @click="confirmingDelete = false">取消</Button>
        <Button variant="destructive" :disabled="saving" @click="remove">删除</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog v-model:open="blockedDialogOpen">
    <DialogContent class="max-w-[20rem]">
      <DialogHeader>
        <DialogTitle class="font-mono font-medium">还不能保存</DialogTitle>
        <DialogDescription class="text-[0.875rem] leading-relaxed text-ink-soft">
          {{ blockedReason }}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter class="flex-row justify-end">
        <Button @click="blockedDialogOpen = false">知道了</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
