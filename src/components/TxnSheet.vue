<script setup lang="ts">
/**
 * 「记一笔」面板 —— 应用里最重要的一个界面。
 *
 * 设计目标是「三次点击之内记完一笔」：
 *   1. 点数字（金额）
 *   2. 点分类
 *   3. 点「记下这笔」
 *
 * 账户、日期、备注都有合理默认值（第一个账户、今天、空），
 * 不需要碰。九成的记账不需要碰它们，所以它们被压成一行三个格子，
 * 而不是各占一整行。
 *
 * 版面照抄一张账簿分录：
 *   上半是「事由 + 金额」这一行（分类在左、金额在右，中间一条单横线），
 *   下半是数字键盘。金额永远右对齐等宽 —— 这样即使还在输入，
 *   数字也已经在它将来会待的那一列上。
 */
import { AlarmClock, ChevronRight, Trash2 } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import AccountPicker from '@/components/AccountPicker.vue'
import CategoryPicker from '@/components/CategoryPicker.vue'
import DateField from '@/components/DateField.vue'
import NumberPad from '@/components/NumberPad.vue'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { toDateKey } from '@/lib/date'
import { resolveIcon } from '@/lib/icons'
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

const categoryPickerOpen = ref(false)
const accountPickerOpen = ref(false)
const transferPickerOpen = ref(false)

/**
 * 上次用过的账户记在本地。
 *
 * 绝大多数人只用一两个账户（微信钱包或支付宝），每次记账都要从列表里
 * 重新选一遍是很具体的摩擦。
 *
 * 存的是 id，所以账户被归档后这个值会失效 —— 取值时必须回退到
 * 「当前可用账户里的第一个」，而不是把一个不存在的 id 直接用上去。
 * 否则界面会显示「未选择」而内部状态不为空，直到提交时才报错。
 */
const LAST_ACCOUNT_KEY = 'shibei:last-account'

function readLastAccountId(): string | null {
  try {
    const stored = localStorage.getItem(LAST_ACCOUNT_KEY)
    if (stored === null) return null
    return ledger.activeAccounts.some((account) => account.id === stored) ? stored : null
  } catch {
    // 无痕模式下 localStorage 可能直接抛错。这只是一个默认值，
    // 没必要因为取不到它而拦住用户记账。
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

const KINDS: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
]

// ── 打开时初始化 ────────────────────────────────────────────────────────────

watch(open, (isOpen) => {
  // 主面板关掉时，三个子面板必须一并关掉。
  //
  // 它们是与 Sheet 平级的兄弟节点而不是它的子节点（嵌套对话框的
  // 焦点陷阱会把键盘导航夹死），所以它们**不会**随着主面板卸载。
  // 不清这个状态的后果是：用户打开过分类面板、又用下滑手势关掉了整个面板，
  // 下次点「记一笔」时分类面板会直接盖在后面，看起来像界面卡住了。
  if (!isOpen) {
    categoryPickerOpen.value = false
    accountPickerOpen.value = false
    transferPickerOpen.value = false
    confirmingDelete.value = false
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

  // 首次打开时账户还没拉回来，上面那次取值一定是 null。
  // 数据到位后再补一次默认值 —— 但只在用户还没自己选过时才补，
  // 否则会把一个刚做完的选择覆盖掉。
  void ledger.ensure().then(() => {
    if (open.value && accountId.value === null) {
      accountId.value = readLastAccountId() ?? ledger.activeAccounts[0]?.id ?? null
    }
  })
})

/**
 * 切换类型时对分类的处理。
 *
 * 只有一件事真的需要清：**支出与收入是两棵不同的分类树**。
 * 带着一个支出分类切到收入，提交时会被服务端的复合外键拒掉
 * （`(category_id, kind)` 必须落在同一个分类上），而用户看到的只是
 * 一句「分类与类型不匹配」，根本不知道分类是什么时候被填进去的。
 *
 * 支出 ↔ 转账则不该清：两者共用「转出账户」这个概念，而转账提交时
 * 本来就会强制不带分类（见 save 里的 payload）。在这里把它清掉，
 * 只是让用户在来回试一下类型之后白丢一次选择。
 */
watch(kind, (next, previous) => {
  const isCategoryKind = (value: TransactionKind) => value !== 'transfer'
  if (isCategoryKind(next) && isCategoryKind(previous) && next !== previous) {
    categoryId.value = null
  }
})

// ── 金额 ────────────────────────────────────────────────────────────────────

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

// ── 分类显示 ────────────────────────────────────────────────────────────────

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

/** 一级分类负责显示图标，选到子目时取父级的图标 */
const categoryIcon = computed(() => {
  const category = selectedCategory.value
  if (!category) return null
  if (category.icon) return category.icon
  if (category.parentId === null) return null
  return ledger.categoryById.get(category.parentId)?.icon ?? null
})

// ── 账户显示 ────────────────────────────────────────────────────────────────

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

// ── 可提交性 ────────────────────────────────────────────────────────────────

/**
 * 支出与收入必须选分类。
 *
 * 数据库允许分类为空，但界面上不放行：一笔没有分类的流水在
 * 「统计」与「预算」里会静默消失（那些查询按分类聚合），
 * 而用户只会觉得「我明明记了，怎么对不上」。
 * 确实不想分类时，预置数据里有「其他」。
 */
const canSave = computed(() => {
  if (amountCents.value <= 0) return false
  if (kind.value === 'transfer') {
    return accountId.value !== null && toAccountId.value !== null && accountId.value !== toAccountId.value
  }
  return categoryId.value !== null
})

// ── 提交 ────────────────────────────────────────────────────────────────────

async function save(): Promise<void> {
  if (!canSave.value || saving.value) return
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
      // 类型不可改。服务端的 PATCH 也不接受 kind —— 改类型会牵动
      // 分类、转入账户、两个账户的余额，改到一半失败会留下自相矛盾的账目。
      await queries.updateTransaction(editing.value.id, {
        amountCents: payload.amountCents,
        occurredOn: payload.occurredOn,
        categoryId: payload.categoryId,
        accountId: payload.accountId,
        toAccountId: payload.toAccountId,
        note: payload.note,
      })
      toast.success('已修改')
    } else {
      await queries.createTransaction(payload)
      toast.success('已记下')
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
      <SheetHeader class="page-x pt-4 pr-14 pb-0 text-left">
        <SheetTitle class="sr-only">{{ editing ? '修改这笔' : '记一笔' }}</SheetTitle>
        <SheetDescription class="sr-only">
          填写金额与分类，然后保存到账簿
        </SheetDescription>

        <!--
          类型选择器。账簿风格的三个字 + 选中处一道墨线，
          而不是彩色药丸：颜色在本应用里留给真正有语义的地方（收入、超支）。
          只在新建时可选 —— 已存在的流水不允许改类型。
        -->
        <div v-if="!editing" class="flex items-center gap-5" role="tablist" aria-label="记账类型">
          <button
            v-for="item in KINDS"
            :key="item.value"
            type="button"
            role="tab"
            :aria-selected="kind === item.value"
            class="border-b-2 pb-2 text-[0.9375rem] transition-colors"
            :class="
              kind === item.value
                ? 'border-ink font-medium text-ink'
                : 'border-transparent text-ink-faint'
            "
            @click="kind = item.value"
          >
            {{ item.label }}
          </button>
        </div>

        <p v-else class="pb-2 text-[0.9375rem] font-medium text-ink">
          修改{{ KINDS.find((k) => k.value === kind)?.label }}
          <span class="ml-1.5 text-[0.8125rem] font-normal text-ink-faint">不可改类型</span>
        </p>
      </SheetHeader>

      <!-- ── 分录行：事由在左，金额在右 ─────────────────────────────── -->
      <div class="page-x pt-1">
        <div class="flex items-baseline justify-between gap-4">
          <!-- 支出 / 收入：选分类 -->
          <button
            v-if="kind !== 'transfer'"
            type="button"
            class="flex min-w-0 items-center gap-1.5 pb-1 text-left"
            @click="categoryPickerOpen = true"
          >
            <component
              :is="resolveIcon(categoryIcon)"
              v-if="categoryIcon"
              :size="18"
              :stroke-width="1.7"
              class="shrink-0 text-ink-soft"
              aria-hidden="true"
            />
            <span
              class="truncate text-[1.0625rem]"
              :class="categoryPath ? 'text-ink' : 'text-ink-faint'"
            >
              {{ categoryPath ?? '选择分类' }}
            </span>
            <ChevronRight :size="15" :stroke-width="1.7" class="shrink-0 text-ink-faint" aria-hidden="true" />
          </button>

          <!-- 转账：选转出账户 -->
          <button
            v-else
            type="button"
            class="flex min-w-0 items-center gap-1.5 pb-1 text-left"
            @click="accountPickerOpen = true"
          >
            <span class="truncate text-[1.0625rem]" :class="accountName ? 'text-ink' : 'text-ink-faint'">
              {{ accountName ?? '选择转出账户' }}
            </span>
            <ChevronRight :size="15" :stroke-width="1.7" class="shrink-0 text-ink-faint" aria-hidden="true" />
          </button>

          <span
            class="num shrink-0 text-[2rem] leading-none tracking-tight"
            :class="amountEmpty ? 'text-ink-faint' : 'text-ink'"
            aria-live="polite"
            :aria-label="`金额 ${amountDisplay} 元`"
          >
            {{ amountDisplay }}
          </span>
        </div>

        <div class="rule-t mt-3"></div>

        <!--
          备注。没有边框，只有一条下划线 —— 它就是账簿上金额旁边的
          那半行小字。placeholder 保留：「备注」是一个不容易被想到的功能，
          留一条空白线会让人以为这里不能写。
        -->
        <input
          v-model="note"
          type="text"
          maxlength="60"
          placeholder="备注"
          @keydown.enter="save"
          class="w-full bg-transparent pt-2.5 pb-2 text-[0.875rem] text-ink outline-none placeholder:text-ink-faint"
        />
      </div>

      <!-- ── 次级字段：账户 / 日期 ─────────────────────────────────────── -->
      <div class="rule-t mt-1 flex items-center">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-baseline gap-2 border-r border-rule-soft px-5 py-3 text-left"
          @click="accountPickerOpen = true"
        >
          <span class="shrink-0 text-[0.8125rem] text-ink-faint">
            {{ kind === 'transfer' ? '转出' : '账户' }}
          </span>
          <span class="truncate text-[0.9375rem]" :class="accountName ? 'text-ink' : 'text-ink-faint'">
            {{ accountName ?? '未选择' }}
          </span>
        </button>

        <div class="flex min-w-0 flex-1 items-baseline gap-2 px-5 py-3">
          <span class="shrink-0 text-[0.8125rem] text-ink-faint">日期</span>
          <DateField v-model="occurredOn" />
        </div>
      </div>

      <!-- 转账独有的「转入账户」行 -->
      <div v-if="kind === 'transfer'" class="rule-t flex items-center">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-baseline gap-2 px-5 py-3 text-left"
          @click="transferPickerOpen = true"
        >
          <span class="shrink-0 text-[0.8125rem] text-ink-faint">转入</span>
          <span
            class="truncate text-[0.9375rem]"
            :class="toAccountName ? 'text-ink' : 'text-ink-faint'"
          >
            {{ toAccountName ?? '选择转入账户' }}
          </span>
        </button>
      </div>

      <!-- ── 数字键盘 ──────────────────────────────────────────────────── -->
      <div class="rule-t"></div>
      <NumberPad @input="onPadInput" />

      <!-- ── 提交 ──────────────────────────────────────────────────────── -->
      <div class="rule-t flex items-center gap-2 px-5 py-3">
        <Button
          v-if="editing"
          variant="ghost"
          size="icon"
          class="shrink-0 text-danger hover:bg-paper-sunk"
          aria-label="删除这一笔"
          @click="confirmingDelete = true"
        >
          <Trash2 :size="18" :stroke-width="1.75" aria-hidden="true" />
        </Button>

        <Button class="flex-1" size="lg" :disabled="!canSave || saving" @click="save">
          {{ saving ? '正在保存' : editing ? '保存修改' : '记下这笔' }}
        </Button>
      </div>

      <!--
        「记不了」的原因要说出来。一个灰掉的按钮不解释自己为什么灰，
        用户会挨个把字段试一遍 —— 而这里其实只差一个分类。
      -->
      <p
        v-if="!canSave && !saving"
        class="page-x flex items-center gap-1.5 pb-3 text-[0.75rem] text-ink-faint"
      >
        <AlarmClock :size="13" :stroke-width="1.6" aria-hidden="true" />
        <template v-if="amountCents <= 0">输入金额后才能保存。</template>
        <template v-else-if="kind === 'transfer' && !toAccountName">转账需要选择转入账户。</template>
        <template v-else-if="kind === 'transfer' && accountId === toAccountId">
          转出与转入不能是同一个账户。
        </template>
        <template v-else-if="kind !== 'transfer' && !categoryPath">
          选择分类后才能保存。
        </template>
      </p>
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
        <DialogTitle class="font-serif font-semibold">删除这一笔？</DialogTitle>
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
</template>
