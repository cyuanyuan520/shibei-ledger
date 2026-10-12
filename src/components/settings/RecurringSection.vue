<script setup lang="ts">
/**
 * 设置页的「周期记账」版块。
 *
 * 列表上每一行必须回答三个问题，缺一个用户就不信任这个功能：
 *   1. 什么时候发生 —— describeSchedule
 *   2. 下一次是哪天 —— nextOccurrence（在服务端算，见 contracts.ts 的说明）
 *   3. 已经生成了几笔 —— generatedCount
 *
 * 第 2 条尤其不能省。周期记账是唯一一种「用户不操作、数据也会变」的功能，
 * 看不到下一次的日期，用户就只能等某天突然发现账本里多了一笔，
 * 然后怀疑是这应用出了错。
 */
import { computed, ref, watch } from 'vue'
import { Plus } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { ApiError } from '@/lib/api'
import RecurringSheet from '@/components/RecurringSheet.vue'
import { Button } from '@/components/ui/button'
import { useResource } from '@/composables/useResource'
import { shortDateKey } from '@/lib/date'
import { formatYuan } from '@/lib/money'
import { queries } from '@/lib/queries'
import { describeSchedule } from '@/lib/schedule'
import { resolveIcon } from '@/lib/icons'
import { useLedgerStore } from '@/stores/ledger'
import type { RecurringRuleDto } from '@shared/contracts'

const ledger = useLedgerStore()
const page = useResource(() => queries.recurringRules())

const sheetOpen = ref(false)
const editing = ref<RecurringRuleDto | null>(null)
/** 正在切换启停的那条规则的 id —— 防止连点，也让按钮能显示「处理中」 */
const toggling = ref<string | null>(null)

watch(
  () => ledger.revision,
  () => void page.load(),
  { immediate: true },
)

const rules = computed(() => page.data.value?.rules ?? [])

function open(rule: RecurringRuleDto | null): void {
  editing.value = rule
  sheetOpen.value = true
}

/**
 * 规则被保存或删除之后必须让整本账簿重新读取。
 *
 * 新建一条开始日期在过去的规则会立刻补出一批流水，而概览与流水页
 * 手里还是旧数据 —— 不 touch 的话它们会一直显示旧数字，
 * 直到用户手动切一次月份才「突然」变对。
 */
function afterChange(): void {
  void page.load()
  ledger.touch()
}

/**
 * 停用与启用走同一个接口。
 *
 * ★ 必须有 try/catch：这个按钮是**乐观**的（点完才去请求），
 *   而失败时如果只抛出去，列表不会刷新、用户看不到任何变化 ——
 *   他会以为自己点漏了，然后反复点。同类操作（BudgetSheet / RecurringSheet）
 *   都有 toast，只有这里是漏的。
 */
async function toggle(rule: RecurringRuleDto): Promise<void> {
  toggling.value = rule.id
  try {
    await queries.updateRecurringRule(rule.id, { isActive: !rule.isActive })
    void page.load()
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '操作失败，请重试')
  } finally {
    toggling.value = null
  }
}
</script>

<template>
  <div>
    <div class="px-5 pt-4">
      <div class="flex items-baseline justify-between gap-3">
        <h2 class="font-mono text-[0.9375rem] font-medium text-ink">周期记账</h2>
        <button
          type="button"
          class="-my-2 flex min-h-6 items-center gap-1 py-2 text-[0.75rem] text-ink-soft"
          @click="open(null)"
        >
          <Plus :size="13" :stroke-width="2" aria-hidden="true" />
          添加
        </button>
      </div>
    </div>

    <div class="px-5 pt-3">
      <div class="h-px bg-rule-soft" role="separator" aria-hidden="true" />
    </div>

    <div v-if="page.error.value" class="px-5 py-4">
      <p class="alert text-[0.8125rem]">{{ page.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="page.load()">重新载入</Button>
    </div>

    <p v-else-if="page.initial.value" class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      正在载入规则…
    </p>

    <div v-else-if="rules.length > 0" class="divide-y divide-rule-soft px-5 py-1">
      <div v-for="rule in rules" :key="rule.id" class="py-3">
        <button
          type="button"
          class="block w-full text-left transition-colors active:bg-paper-sunk"
          @click="open(rule)"
        >
          <div class="flex items-baseline justify-between gap-3">
            <span class="flex min-w-0 items-center gap-2">
              <component
                :is="resolveIcon(rule.categoryIcon)"
                v-if="resolveIcon(rule.categoryIcon)"
                :size="14"
                :stroke-width="1.75"
                class="shrink-0 text-ink-soft"
                aria-hidden="true"
              />
              <span class="truncate text-[0.9375rem]" :class="rule.isActive ? 'text-ink' : 'text-ink-faint'">
                {{ rule.categoryName ?? (rule.kind === 'transfer' ? '转账' : '未分类') }}
                <span v-if="rule.note" class="text-ink-soft"> · {{ rule.note }}</span>
              </span>
            </span>
            <span class="num shrink-0 text-[0.9375rem]" :class="rule.isActive ? 'text-ink' : 'text-ink-faint'">
              {{ rule.kind === 'income' ? '+' : rule.kind === 'expense' ? '\u2212' : '' }}{{ formatYuan(rule.amountCents) }}
            </span>
          </div>

          <p class="machine mt-1">
            {{ describeSchedule(rule) }}
            ·
            <template v-if="rule.nextOccurrence">下次 {{ shortDateKey(rule.nextOccurrence) }}</template>
            <template v-else-if="!rule.isActive">已停用</template>
            <template v-else>没有下一次</template>
            · 已生成 {{ rule.generatedCount }} 笔
          </p>
        </button>

        <!--
          停用 / 启用做成行内的小字，而不是另起一排按钮。
          它不是这个列表的主要动作（主要动作是「点进去改规则」），
          而一个与主要动作同样显眼的开关会让用户误以为「启用中」是个需要处理的状态。

          但这行小字只有 18px 高，够不到 24px 的触摸目标下限，而且它不在句子里，
          用不上行内例外。用伪元素把可点区域上下各撑 6px、左右各 8px：
          视觉一点没变，能点到的地方从 52×18 变成 68×30。
        -->
        <button
          type="button"
          class="machine relative mt-1.5 underline decoration-rule decoration-1 underline-offset-2 disabled:no-underline after:absolute after:-inset-x-2 after:-inset-y-1.5 after:content-['']"
          :disabled="toggling === rule.id"
          @click="toggle(rule)"
        >
          {{ toggling === rule.id ? '处理中…' : rule.isActive ? '停用' : '重新启用' }}
        </button>
      </div>
    </div>

    <p v-else class="px-5 py-4 text-[0.8125rem] text-ink-faint">
      还没有周期规则。房租、话费、订阅这类每月固定的一笔，交给它自动记。
    </p>

    <p class="px-5 pb-4 text-[0.75rem] leading-relaxed text-ink-faint">
      规则在被打开时补生成，不会重复计入
    </p>

    <RecurringSheet v-model:open="sheetOpen" :rule="editing" @saved="afterChange" @deleted="afterChange" />
  </div>
</template>
