<script setup lang="ts">
/** 月度预算按月份与分类保存，仅支持总预算和一级支出分类。 */
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { ApiError } from '@/lib/api'
import { formatYuan, parseYuanToCents, centsToInputValue } from '@/lib/money'
import { monthPeriodLabel } from '@/lib/date'
import { queries } from '@/lib/queries'
import { resolveIcon } from '@/lib/icons'
import { useLedgerStore } from '@/stores/ledger'
import type { BudgetDto } from '@shared/contracts'

const props = defineProps<{
  open: boolean
  month: string
  /** 要修改的那条；null 表示新建 */
  budget: BudgetDto | null
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'saved', budget: BudgetDto): void
  (e: 'deleted', id: string): void
}>()

const ledger = useLedgerStore()

/** null = 总预算 */
const categoryId = ref<string | null>(null)
const amount = ref('')
const saving = ref(false)

const isEdit = computed(() => props.budget !== null)

watch(
  () => props.open,
  (open) => {
    if (!open) return
    categoryId.value = props.budget?.categoryId ?? null
    amount.value = props.budget ? centsToInputValue(props.budget.amountCents) : ''
  },
)

const amountCents = computed(() => parseYuanToCents(amount.value))
const canSave = computed(() => amountCents.value !== null && amountCents.value > 0 && !saving.value)

/** 预算仅允许选择一级支出分类。 */
const options = computed(() =>
  ledger.tree.expense.map((node) => ({ id: node.id, name: node.name, icon: node.icon })),
)

function pickCategory(id: string | null): void {
  categoryId.value = id
}

async function save(): Promise<void> {
  if (!canSave.value || amountCents.value === null) return
  saving.value = true

  try {
    const result = await queries.saveBudget({
      month: props.month,
      categoryId: categoryId.value,
      amountCents: amountCents.value,
    })
    if (result.budget) emit('saved', result.budget)
    toast.success(isEdit.value ? '预算已更新' : '预算已设定')
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败，请重试')
  } finally {
    saving.value = false
  }
}

async function remove(): Promise<void> {
  if (!props.budget) return
  saving.value = true
  try {
    await queries.deleteBudget(props.budget.id)
    emit('deleted', props.budget.id)
    toast.success('预算已删除')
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
        <SheetTitle>{{ isEdit ? '修改预算' : '设定预算' }}</SheetTitle>
        <SheetDescription>{{ monthPeriodLabel(month) }}的预算</SheetDescription>
      </SheetHeader>

      <div class="space-y-5 px-4 pt-2 pb-6">
        <!-- 限额-->
        <div>
          <label class="receipt-label" for="budget-amount">预算金额</label>
          <div class="mt-2 flex items-baseline gap-2 border-b-2 border-ink pb-2">
            <span class="font-mono text-[1.375rem] leading-none text-ink-soft">¥</span>
            <Input
              id="budget-amount"
              v-model="amount"
              inputmode="decimal"
              placeholder="0.00"
              class="num h-auto flex-1 border-0 bg-transparent px-0 text-[1.75rem] leading-none shadow-none focus-visible:ring-0"
            />
          </div>
          <p v-if="budget" class="machine mt-2 leading-relaxed">
            已支出 {{ formatYuan(budget.spentCents) }}
          </p>
        </div>

        <!-- 范围-->
        <div>
          <span class="receipt-label">范围</span>

          <div class="mt-2 divide-y divide-rule-soft border-y border-rule-soft">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors active:bg-paper-sunk"
              :class="categoryId === null ? 'text-ink' : 'text-ink-soft'"
              @click="pickCategory(null)"
            >
              <span class="text-[0.9375rem]">总预算</span>
              <span v-if="categoryId === null" class="machine">已选</span>
            </button>

            <button
              v-for="option in options"
              :key="option.id"
              type="button"
              class="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors active:bg-paper-sunk"
              :class="categoryId === option.id ? 'text-ink' : 'text-ink-soft'"
              @click="pickCategory(option.id)"
            >
              <span class="flex items-center gap-2.5">
                <component
                  :is="resolveIcon(option.icon)"
                  v-if="resolveIcon(option.icon)"
                  :size="15"
                  :stroke-width="1.75"
                  aria-hidden="true"
                />
                <span class="text-[0.9375rem]">{{ option.name }}</span>
              </span>
              <span v-if="categoryId === option.id" class="machine">已选</span>
            </button>
          </div>

          <p class="machine mt-2 leading-relaxed">
            分类预算包含其子分类支出，仅一级分类可设置
          </p>
        </div>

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
            {{ saving ? '保存中…' : isEdit ? '保存修改' : '设定预算' }}
          </Button>
        </div>
      </div>
    </SheetContent>
  </Sheet>
</template>
