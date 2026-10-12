<script setup lang="ts">
/**
 * 「记一笔」—— 一张正在打印的小票。
 *
 * 面板从屏幕下沿推上来，上沿带锯齿撕边（样式在 main.css 的
 * `[data-slot='sheet-content'][data-side='bottom']::before`）。
 * 它读起来应该像一张纸正从打印机里吐出来 —— 这是整套设计里
 * 「用形制代替装饰」最集中的一处：抽屉不需要圆角和投影来说明
 * 「我在你上面」，撕边本身就把这件事说完了。
 *
 * ── 版面 ──
 *
 *   支出 · 收入 · 转账         ← 印刷体标签 + 一道墨线
 *   分类 ▸ 午餐        32.50   ← 事由在左，金额在右（大号等宽）
 *   ─────────────────────
 *   备注
 *   账户        日期           ← 字段：标签在上、值在下
 *   现金        今天
 *   ─────────────────────
 *   1  2  3                    ← 收银机键盘
 *   4  5  6
 *   7  8  9
 *   .  0  ⌫
 *   [      记下这笔      ]     ← 黑块白字
 *
 * ── 字段为什么是「标签在上、值在下」 ──
 *
 * 原来的写法是「标签 值」同行，靠 `items-baseline` 对齐。
 * 那是一个脆弱的结构：只要有一格里的值是个 flex 容器（比如带图标的日期），
 * 它的基线就变成第一个子项的基线，整格会被顶偏 —— 这个错真的发生过。
 *
 * 改成上下两行之后，每一格的内部结构完全相同，对齐不再是「算出来的」
 * 而是「不可能不对」。顺带它也真的更像小票：票面上的字段就是那样印的。
 */
import { AlarmClock, ChevronRight, Trash2 } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import AccountPicker from '@/components/AccountPicker.vue'
import CategoryPicker from '@/components/CategoryPicker.vue'
import DateField from '@/components/DateField.vue'
import NumberPad from '@/components/NumberPad.vue'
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

const categoryPickerOpen = ref(false)
const accountPickerOpen = ref(false)
const transferPickerOpen = ref(false)

const KINDS: { value: TransactionKind; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
]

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
    return (
      accountId.value !== null && toAccountId.value !== null && accountId.value !== toAccountId.value
    )
  }
  return categoryId.value !== null
})

/**
 * 只在按钮灰掉这件事说不出口的时候才提示。
 *
 * 金额为空、分类未选都不在此列：两处都在屏幕上，「记下这笔」是灰的，
 * 一眼就能看出来。而给出提示会让这一行随输入出现与消失，面板高度跟着变 ——
 * 恰好发生在键盘弹起、正在输入金额的那一刻。
 */
const blockedReason = computed(() => {
  if (kind.value === 'transfer') {
    if (!toAccountName.value) return '转账需要选择转入账户。'
    if (accountId.value === toAccountId.value) return '转出与转入不能是同一个账户。'
  }
  return null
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
      <SheetHeader class="px-5 pt-4 pb-0 pr-14 text-left">
        <SheetTitle class="sr-only">{{ editing ? '修改这笔' : '记一笔' }}</SheetTitle>
        <SheetDescription class="sr-only">填写金额与分类，然后保存到账簿</SheetDescription>

        <!--
          类型选择器。小票上没有分段控件，只有印刷体 ——
          三个词，选中的那个下面压一道墨线。
          只在新建时可选：已存在的流水不允许改类型。
        -->
        <div v-if="!editing" class="flex items-center gap-5" role="tablist" aria-label="记账类型">
          <button
            v-for="item in KINDS"
            :key="item.value"
            type="button"
            role="tab"
            :aria-selected="kind === item.value"
            class="border-b-2 pb-2 font-mono text-[0.875rem] tracking-wide transition-colors"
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

        <p v-else class="pb-2 font-mono text-[0.875rem] tracking-wide text-ink">
          修改{{ KINDS.find((k) => k.value === kind)?.label }}
          <span class="ml-2 text-[0.75rem] tracking-normal text-ink-faint">不可改类型</span>
        </p>
      </SheetHeader>

      <!-- ── 分录行：事由在左，金额在右 ─────────────────────────────── -->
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
            class="num shrink-0 text-[2rem] leading-none font-medium tracking-tight"
            :class="amountEmpty ? 'text-ink-faint' : 'text-ink'"
            aria-live="polite"
            :aria-label="`金额 ${amountDisplay} 元`"
          >
            {{ amountDisplay }}
          </span>
        </div>

        <div class="perf mt-3"></div>

        <!--
          备注只有一条下划线，没有边框 —— 它就是票面上金额旁边那半行小字。

          ★ 这里原先有 `outline-none`，它把聚焦环静默地消掉了。

          :focus-visible 的环写在 main.css 的 @layer base 里，而
          `outline-none` 是 utilities 层的工具类 —— **层优先级高于选择器特异性**，
          所以全局那条规则被整条清掉，而不是被覆盖成另一种样式。
          实测：聚焦前后那块区域 76744 个像素里变化 **0**。
          （同一个坑在 [role='tabpanel'] 上已经踩过一次。）

          ★ 另外它原先没有可访问名称，只有一个 placeholder ——
          而 placeholder 不是标签：输入之后它就没了，屏幕阅读器也不一定念它。
        -->
        <input
          v-model="note"
          type="text"
          maxlength="60"
          placeholder="备注"
          aria-label="备注"
          class="w-full bg-transparent py-2.5 text-[0.875rem] text-ink placeholder:text-ink-faint focus-visible:shadow-[inset_0_-2px_0_var(--ink)] focus-visible:outline-none"
          @keydown.enter="save"
        />
      </div>

      <!-- ── 字段：标签在上、值在下 ──────────────────────────────────── -->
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

        <!-- 转账独有的转入账户。单独占满一行，因为它是转账的必要条件，
             不跟别的字段挤在一起。 -->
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

      <!-- ── 收银机键盘 ────────────────────────────────────────────────── -->
      <NumberPad @input="onPadInput" />

      <!-- ── 提交：黑块白字 ────────────────────────────────────────────── -->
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

        <Button class="flex-1" size="lg" :disabled="!canSave || saving" @click="save">
          {{ saving ? '正在保存' : editing ? '保存修改' : '记下这笔' }}
        </Button>
      </div>

      <p
        v-if="blockedReason && !saving"
        class="flex items-center gap-1.5 px-5 pb-3 text-[0.75rem] text-ink-faint"
      >
        <AlarmClock :size="12" :stroke-width="1.6" aria-hidden="true" />
        {{ blockedReason }}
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
</template>
