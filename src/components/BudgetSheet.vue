<script setup lang="ts">
/**
 * 月度预算的新建 / 修改。
 *
 * ── 为什么身份是「月份 + 分类」而不是一条记录的 id ──
 *
 * 用户做的事只有一件：「给 10 月的餐饮定 1500」。他已经设过一次了，
 * 现在只是想改成 1800。所以这个面板的保存动作在服务端是 upsert ——
 * 面板本身不需要知道这是新建还是修改，界面也不该让用户感觉到那个区别。
 *
 * ── 为什么只能选一级分类 ──
 *
 * 给「午餐」单独定预算、同时又给它的一级分类「餐饮」定了预算，
 * 就会出现两个上限互相包含的关系：用户在午餐上超了、在餐饮上没超，
 * 两个数字都对，而他不知道该看哪一个。
 * 细分留给子分类去承载（它们本来就没有独立预算），上限只在一级设一个。
 */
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

/** 一级支出分类。预算只对支出有意义 —— 给工资定上限是说不通的事。 */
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
        <!-- ── 限额 ─────────────────────────────────────────────── -->
        <div>
          <label class="receipt-label" for="budget-amount">每月不超过</label>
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
            本月已经花掉 {{ formatYuan(budget.spentCents) }}
          </p>
        </div>

        <!-- ── 范围 ─────────────────────────────────────────────── -->
        <div>
          <span class="receipt-label">范围</span>

          <div class="mt-2 divide-y divide-rule-soft border-y border-rule-soft">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors active:bg-paper-sunk"
              :class="categoryId === null ? 'text-ink' : 'text-ink-soft'"
              @click="pickCategory(null)"
            >
              <span class="text-[0.9375rem]">整月总额</span>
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
            一级分类的预算把它的子分类也算在内<br />
            想更细地分，用子分类记账，不另设预算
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
