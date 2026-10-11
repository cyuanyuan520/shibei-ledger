<script setup lang="ts">
/**
 * 周期记账规则的新建 / 修改。
 *
 * ── 这个面板最重要的职责不是填表，是提前说清楚「保存后会发生什么」 ──
 *
 * 周期规则与其它数据不同：它一保存就会**倒着补出一批历史账目**。
 * 「房租，每月 1 号」这条规则如果开始日期选了半年前，保存的那一刻
 * 账本里会凭空多出六笔房租。用户不会把这件事联系到自己刚才的操作上 ——
 * 他只会看到「账本变多了」。
 *
 * 所以两件事必须做：
 *   1. 开始日期默认是**今天**，而不是空着或某个月初
 *   2. 只要开始日期在过去，就在按钮上方用一行字说明会补出多少笔
 *
 * ── 「停用」与「删除」是两个动作，不是两个说法 ──
 *
 * 停用：以后不再自动生成，已经生成的账目保留
 * 删除：规则本身也不要了，已经生成的账目**仍然保留**
 *
 * 两者都会保留历史，因为那些是真实发生过的钱。把它们合成一个「删除」
 * 会让用户以为会连带删掉历史账，从而不敢动 —— 于是规则永远留在那里。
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
import AccountPicker from '@/components/AccountPicker.vue'
import CategoryPicker from '@/components/CategoryPicker.vue'
import DateField from '@/components/DateField.vue'
import { ApiError } from '@/lib/api'
import { centsToInputValue, parseYuanToCents } from '@/lib/money'
import { toDateKey } from '@/lib/date'
import { queries } from '@/lib/queries'
import { catchUpWarning, describeSchedule, editStartWarning, WEEKDAY_LABELS } from '@/lib/schedule'
import type { RecurrenceFrequency, TransactionKind } from '@shared/domain'
import type { RecurringRuleDto } from '@shared/contracts'
import { useLedgerStore } from '@/stores/ledger'

const props = defineProps<{ open: boolean; rule: RecurringRuleDto | null }>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'saved', rule: RecurringRuleDto): void
  (e: 'deleted', id: string): void
}>()

const ledger = useLedgerStore()

const kind = ref<TransactionKind>('expense')
const amount = ref('')
const categoryId = ref<string | null>(null)
const accountId = ref<string | null>(null)
const toAccountId = ref<string | null>(null)
const note = ref('')

const frequency = ref<RecurrenceFrequency>('monthly')
const intervalCount = ref(1)
const dayOfMonth = ref(1)
const dayOfWeek = ref(1)
const startsOn = ref(toDateKey(new Date()))
const endsOn = ref<string | null>(null)
const isActive = ref(true)

const saving = ref(false)
const categoryPickerOpen = ref(false)
const accountPickerOpen = ref(false)
const transferPickerOpen = ref(false)

const isEdit = computed(() => props.rule !== null)
const isTransfer = computed(() => kind.value === 'transfer')

watch(
  () => props.open,
  (open) => {
    if (!open) return
    const rule = props.rule

    if (rule) {
      kind.value = rule.kind
      amount.value = centsToInputValue(rule.amountCents)
      categoryId.value = rule.categoryId
      accountId.value = rule.accountId
      toAccountId.value = rule.toAccountId
      note.value = rule.note
      frequency.value = rule.frequency
      intervalCount.value = rule.intervalCount
      dayOfMonth.value = rule.dayOfMonth ?? 1
      dayOfWeek.value = rule.dayOfWeek ?? 1
      startsOn.value = rule.startsOn
      endsOn.value = rule.endsOn
      isActive.value = rule.isActive
    } else {
      kind.value = 'expense'
      amount.value = ''
      categoryId.value = null
      accountId.value = null
      toAccountId.value = null
      note.value = ''
      frequency.value = 'monthly'
      intervalCount.value = 1
      dayOfMonth.value = Number(toDateKey(new Date()).slice(8, 10))
      dayOfWeek.value = 1
      // ★ 默认今天。默认成月初或留空都会让「一保存就补出一堆账」成为默认行为。
      startsOn.value = toDateKey(new Date())
      endsOn.value = null
      isActive.value = true
    }
  },
)

// 频率切换时清掉另一边，避免留下一个「每月 15 号 + 周三」这种多余的组合
watch(frequency, (value) => {
  if (value !== 'monthly') dayOfMonth.value = 0
  if (value !== 'weekly') dayOfWeek.value = -1
  if (value === 'monthly' && dayOfMonth.value === 0) dayOfMonth.value = Number(toDateKey(new Date()).slice(8, 10))
  if (value === 'weekly' && dayOfWeek.value === -1) dayOfWeek.value = 1
})

const amountCents = computed(() => parseYuanToCents(amount.value))

const needsCategory = computed(() => !isTransfer.value)
const categoryName = computed(() => {
  for (const node of ledger.tree[kind.value === 'income' ? 'income' : 'expense']) {
    if (node.id === categoryId.value) return node.name
    const child = node.children.find((c) => c.id === categoryId.value)
    if (child) return `${node.name} › ${child.name}`
  }
  return null
})

const accountName = computed(
  () => ledger.accounts.find((a) => a.id === accountId.value)?.name ?? null,
)
const toAccountName = computed(
  () => ledger.accounts.find((a) => a.id === toAccountId.value)?.name ?? null,
)

const scheduleText = computed(() =>
  describeSchedule({
    frequency: frequency.value,
    intervalCount: intervalCount.value,
    dayOfMonth: frequency.value === 'monthly' ? dayOfMonth.value : null,
    dayOfWeek: frequency.value === 'weekly' ? dayOfWeek.value : null,
  }),
)

/** 每年大约发生几次。只用于把「开始日期在过去」换算成「会补出多少笔」。 */
const perYear = computed(() => {
  const every = Math.max(1, intervalCount.value)
  switch (frequency.value) {
    case 'daily':
      return 365 / every
    case 'weekly':
      return 52 / every
    case 'monthly':
      return 12 / every
    case 'yearly':
      return 1 / every
  }
})

const warning = computed(() => {
  const today = toDateKey(new Date())
  // 新建：说「会补出多少笔」。
  // 编辑：说「把开始日期改早会发生什么」—— 那个问题在编辑时才存在，
  // 而它不提示的话用户会看到「保存成功」但「已生成 N 笔」没变，以为没生效。
  if (isEdit.value && props.rule) {
    return editStartWarning(startsOn.value, props.rule.startsOn, today, perYear.value)
  }
  return catchUpWarning(startsOn.value, today, perYear.value)
})

const canSave = computed(() => {
  if (saving.value || amountCents.value === null || amountCents.value <= 0) return false
  if (needsCategory.value && categoryId.value === null) return false
  if (isTransfer.value && (accountId.value === null || toAccountId.value === null)) return false
  return true
})

async function save(): Promise<void> {
  if (!canSave.value || amountCents.value === null) return
  saving.value = true

  const payload = {
    kind: kind.value,
    amountCents: amountCents.value,
    categoryId: isTransfer.value ? null : categoryId.value,
    accountId: accountId.value,
    toAccountId: isTransfer.value ? toAccountId.value : null,
    note: note.value,
    frequency: frequency.value,
    intervalCount: intervalCount.value,
    // 只给当前频率需要的那一个。数据库上有 CHECK 要求「每月必须有几号」，
    // 多传一个无关的日期不会报错，但会让下一次改频率时留下一个过期的值。
    dayOfMonth: frequency.value === 'monthly' ? dayOfMonth.value : null,
    dayOfWeek: frequency.value === 'weekly' ? dayOfWeek.value : null,
    startsOn: startsOn.value,
    endsOn: endsOn.value,
  }

  try {
    const result = props.rule
      ? await queries.updateRecurringRule(props.rule.id, { ...payload, isActive: isActive.value })
      : await queries.createRecurringRule(payload)

    if (result.rule) emit('saved', result.rule)
    toast.success(isEdit.value ? '规则已更新' : '规则已创建')
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败，请重试')
  } finally {
    saving.value = false
  }
}

async function remove(): Promise<void> {
  if (!props.rule) return
  saving.value = true
  try {
    await queries.deleteRecurringRule(props.rule.id)
    emit('deleted', props.rule.id)
    toast.success('规则已删除，已生成的账目保留')
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '删除失败，请重试')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent side="bottom" class="max-h-[92dvh] overflow-y-auto">
      <SheetHeader>
        <SheetTitle>{{ isEdit ? '修改周期记账' : '新增周期记账' }}</SheetTitle>
        <SheetDescription>到日子自动记一笔</SheetDescription>
      </SheetHeader>

      <div class="space-y-5 px-4 pt-2 pb-6">
        <!-- ── 类型 ─────────────────────────────────────────────── -->
        <div class="flex gap-2">
          <Button
            v-for="option in (['expense', 'income', 'transfer'] as const)"
            :key="option"
            class="flex-1"
            :variant="kind === option ? 'default' : 'outline'"
            @click="kind = option"
          >
            {{ option === 'expense' ? '支出' : option === 'income' ? '收入' : '转账' }}
          </Button>
        </div>

        <!-- ── 金额 ─────────────────────────────────────────────── -->
        <div>
          <label class="receipt-label" for="rule-amount">每次金额</label>
          <div class="mt-2 flex items-baseline gap-2 border-b-2 border-ink pb-2">
            <span class="font-mono text-[1.375rem] leading-none text-ink-soft">¥</span>
            <Input
              id="rule-amount"
              v-model="amount"
              inputmode="decimal"
              placeholder="0.00"
              class="num h-auto flex-1 border-0 bg-transparent px-0 text-[1.75rem] leading-none shadow-none focus-visible:ring-0"
            />
          </div>
        </div>

        <!-- ── 分类 / 账户 ──────────────────────────────────────── -->
        <div class="divide-y divide-rule-soft border-y border-rule-soft">
          <button
            v-if="!isTransfer"
            type="button"
            class="flex w-full items-center justify-between gap-3 py-3 text-left"
            @click="categoryPickerOpen = true"
          >
            <span class="receipt-label">分类</span>
            <span class="flex items-center gap-2 text-[0.9375rem]" :class="categoryName ? 'text-ink' : 'text-ink-faint'">
              {{ categoryName ?? '选择分类' }}
            </span>
          </button>

          <button
            type="button"
            class="flex w-full items-center justify-between gap-3 py-3 text-left"
            @click="accountPickerOpen = true"
          >
            <span class="receipt-label">{{ isTransfer ? '从' : '账户' }}</span>
            <span class="text-[0.9375rem]" :class="accountName ? 'text-ink' : 'text-ink-faint'">
              {{ accountName ?? '选择账户' }}
            </span>
          </button>

          <button
            v-if="isTransfer"
            type="button"
            class="flex w-full items-center justify-between gap-3 py-3 text-left"
            @click="transferPickerOpen = true"
          >
            <span class="receipt-label">到</span>
            <span class="text-[0.9375rem]" :class="toAccountName ? 'text-ink' : 'text-ink-faint'">
              {{ toAccountName ?? '选择账户' }}
            </span>
          </button>

          <div class="flex items-center justify-between gap-3 py-3">
            <label class="receipt-label" for="rule-note">备注</label>
            <Input
              id="rule-note"
              v-model="note"
              placeholder="可不填"
              class="h-auto max-w-[60%] border-0 bg-transparent px-0 text-right text-[0.9375rem] shadow-none focus-visible:ring-0"
            />
          </div>
        </div>

        <!-- ── 频率 ─────────────────────────────────────────────── -->
        <div>
          <span class="receipt-label">重复</span>

          <div class="mt-2 flex gap-2">
            <Button
              v-for="option in (['daily', 'weekly', 'monthly', 'yearly'] as const)"
              :key="option"
              class="flex-1 px-1"
              :variant="frequency === option ? 'default' : 'outline'"
              @click="frequency = option"
            >
              {{ option === 'daily' ? '每天' : option === 'weekly' ? '每周' : option === 'monthly' ? '每月' : '每年' }}
            </Button>
          </div>

          <!-- 每 N 个周期 -->
          <div class="mt-3 flex items-center gap-3">
            <span class="text-[0.875rem] text-ink-soft">每隔</span>
            <Input
              v-model.number="intervalCount"
              type="number"
              min="1"
              max="365"
              class="num h-8 w-16 text-center text-[0.9375rem]"
            />
            <span class="text-[0.875rem] text-ink-soft">
              {{ frequency === 'daily' ? '天' : frequency === 'weekly' ? '周' : frequency === 'monthly' ? '个月' : '年' }}
            </span>
            <span class="ml-auto text-[0.875rem] text-ink">{{ scheduleText }}</span>
          </div>

          <!-- 每月几号 -->
          <div v-if="frequency === 'monthly'" class="mt-3">
            <span class="receipt-label">每月的第几天</span>
            <div class="mt-2 flex flex-wrap gap-1.5">
              <button
                v-for="day in 31"
                :key="day"
                type="button"
                class="num h-8 w-8 border text-[0.75rem] transition-colors"
                :class="
                  dayOfMonth === day
                    ? 'border-ink bg-ink text-paper'
                    : 'border-rule-soft text-ink-soft active:bg-paper-sunk'
                "
                @click="dayOfMonth = day"
              >
                {{ day }}
              </button>
            </div>
            <p class="machine mt-2 leading-relaxed">
              当月没有这一天时取当月最后一天<br />
              31 号在 2 月会落在 28 / 29 号，3 月回到 31 号
            </p>
          </div>

          <!-- 每周星期几 -->
          <div v-if="frequency === 'weekly'" class="mt-3">
            <span class="receipt-label">星期几</span>
            <div class="mt-2 flex gap-1.5">
              <button
                v-for="(label, index) in WEEKDAY_LABELS"
                :key="label"
                type="button"
                class="h-8 flex-1 border text-[0.75rem] transition-colors"
                :class="
                  dayOfWeek === index
                    ? 'border-ink bg-ink text-paper'
                    : 'border-rule-soft text-ink-soft active:bg-paper-sunk'
                "
                @click="dayOfWeek = index"
              >
                {{ label.replace('周', '') || label }}
              </button>
            </div>
          </div>
        </div>

        <!-- ── 起止 ─────────────────────────────────────────────── -->
        <div class="divide-y divide-rule-soft border-y border-rule-soft">
          <div class="flex items-center justify-between gap-3 py-3">
            <span class="receipt-label">开始</span>
            <DateField v-model="startsOn" />
          </div>

          <div class="flex items-center justify-between gap-3 py-3">
            <span class="receipt-label">结束</span>
            <div class="flex items-center gap-3">
              <span v-if="endsOn === null" class="text-[0.875rem] text-ink-soft">一直重复</span>
              <DateField v-else v-model="endsOn" />
              <button
                type="button"
                class="machine underline decoration-rule decoration-1 underline-offset-2"
                @click="endsOn = endsOn === null ? startsOn : null"
              >
                {{ endsOn === null ? '设定' : '取消' }}
              </button>
            </div>
          </div>

          <div v-if="isEdit" class="flex items-center justify-between gap-3 py-3">
            <label class="receipt-label" for="rule-active">启用</label>
            <Switch id="rule-active" v-model="isActive" />
          </div>
        </div>

        <!-- 会补出多少历史账 —— 必须在按钮之前说 -->
        <p v-if="warning" class="alert text-[0.8125rem]">{{ warning }}</p>
        <p v-else-if="!isEdit" class="machine leading-relaxed">
          开始日期是今天，保存时不会补出历史账目
        </p>
        <p v-else class="machine leading-relaxed">
          改早「开始」会重新补出那段历史<br />
          改晚不会删掉已经生成的账
        </p>

        <div class="flex gap-2 pt-1">
          <Button
            v-if="isEdit"
            variant="destructive"
            class="flex-1"
            :disabled="saving"
            @click="remove"
          >
            删除
          </Button>
          <Button class="flex-[2]" :disabled="!canSave" @click="save">
            {{ saving ? '保存中…' : isEdit ? '保存修改' : '创建规则' }}
          </Button>
        </div>

        <p v-if="isEdit" class="machine leading-relaxed">
          删除规则不会删掉已经生成的账目 ——<br />
          那些是真实发生过的钱。只是以后不再自动记了。
        </p>
        <p v-else class="machine leading-relaxed">
          规则只是一个模板，账目在打开应用时补出来<br />
          补生成是幂等的，不会重复
        </p>
      </div>
    </SheetContent>
  </Sheet>

  <CategoryPicker
    v-model:open="categoryPickerOpen"
    :kind="kind === 'income' ? 'income' : 'expense'"
    :selected-id="categoryId"
    @select="
      (id) => {
        categoryId = id
        categoryPickerOpen = false
      }
    "
  />

  <AccountPicker
    v-model:open="accountPickerOpen"
    :title="isTransfer ? '从哪个账户' : '账户'"
    :selected-id="accountId"
    :exclude-id="isTransfer ? toAccountId : null"
    @select="
      (id) => {
        accountId = id
        accountPickerOpen = false
      }
    "
  />

  <AccountPicker
    v-model:open="transferPickerOpen"
    title="转到哪个账户"
    :selected-id="toAccountId"
    :exclude-id="accountId"
    @select="
      (id) => {
        toAccountId = id
        transferPickerOpen = false
      }
    "
  />
</template>
