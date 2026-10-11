<script setup lang="ts">
/**
 * 概览 —— 翻开账簿先看结算。
 *
 * 三个数字（支出 / 收入 / 结余）右对齐在同一列，中间用账簿的结算双横线隔开，
 * 于是可以竖着读成一式算术。这是整套设计的落点，其它元素都为它让路。
 *
 * 数字全部来自 /api/summary 的**全月**合计，而不是最近几笔的合计：
 * 概览页显示的必须是「这个月怎么样」，而不是「最近这几笔怎么样」。
 */
import { computed, ref, watch } from 'vue'
import LedgerEmpty from '@/components/LedgerEmpty.vue'
import LedgerHead from '@/components/LedgerHead.vue'
import LedgerRow from '@/components/LedgerRow.vue'
import LedgerSettlement from '@/components/LedgerSettlement.vue'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { openTxnSheetForEdit } from '@/composables/useTxnSheet'
import { useResource } from '@/composables/useResource'
import { monthKeyLabel, toMonthKey } from '@/lib/date'
import { formatYuan } from '@/lib/money'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'

const ledger = useLedgerStore()

const month = ref(toMonthKey(new Date()))

/** 概览只展示最近几笔 —— 这里重要的是「结算」，不是流水全貌 */
const RECENT = 5

/**
 * 月份与它的载荷绑成一个单元，理由与 LedgerView 相同：
 * 月份是同步变化的，而响应是异步到达的，两者分开就会出现
 * 「四月的抬头配三月的数字」。这里只有一个来源，所以它只是「旧数字配新抬头」，
 * 但那同样是在笃定地展示一个错的东西。
 */
const page = useResource(async () => {
  const requested = month.value
  const summary = await queries.summary(requested, RECENT)
  return { month: requested, summary }
})

const current = computed(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value : null,
)

const loadingCurrent = computed(() => current.value === null && page.error.value === null)

/**
 * 「最近几笔」没有按日分组。
 * 概览页把最近几笔摊平列出来就够了 —— 日结是「流水」页的职责，
 * 在这里再分一次组会让页面多出很多日期栏，把上面那三个数字挤下去。
 */
const recent = computed(() => current.value?.summary.recent ?? [])
const totals = computed(() => current.value?.summary.totals ?? null)

/** 已经是本月时，不再显示「本月支出」这类冗余说明 */
const isCurrentMonth = computed(() => month.value === toMonthKey(new Date()))

const averageLabel = computed(() => {
  const cents = current.value?.summary.averageDailyExpenseCents
  return cents === undefined ? null : formatYuan(cents)
})

const year = computed(() => Number(month.value.slice(0, 4)))

function reload(): void {
  void page.load()
}

watch(month, reload, { immediate: true })
watch(() => ledger.revision, reload)

// 这里曾经还有一个 `watch(() => toDateKey(new Date()).slice(0, 7), reload)`，
// 意图是「应用挂过夜之后自动换到新月份」。但那个 getter 里没有任何响应式依赖，
// 所以它一次都不会触发 —— 一个看起来在做事的空壳比没有更糟：
// 下一个人会以为跨零点已经处理过了。真要处理就得用定时器比对月份，
// 首版不做；用户重新打开应用时页面本来就会重新挂载。
</script>

<template>
  <div class="pb-4">
    <LedgerHead :month="Number(month.slice(5, 7))" :year="year">
      <template #aside>
        <div class="flex items-center gap-2">
          <span class="num text-[0.8125rem] leading-none text-ink-faint">{{ year }}</span>
          <MonthSwitcher v-model="month" />
        </div>
      </template>
    </LedgerHead>

    <!-- 首次加载：用与真实版面同形的骨架，避免加载完成后整页跳动 -->
    <template v-if="loadingCurrent">
      <section class="page-x pt-6" aria-busy="true">
        <div v-for="n in 3" :key="n" class="flex items-baseline justify-between gap-4 py-2.5">
          <Skeleton class="h-4 w-12 rounded-sm" />
          <Skeleton class="h-4 w-24 rounded-sm" />
        </div>
        <div class="mt-1.5 h-[3px] border-t-[3px] border-double border-rule-soft"></div>
        <div class="flex items-baseline justify-between gap-4 pt-3">
          <Skeleton class="h-4 w-12 rounded-sm" />
          <Skeleton class="h-6 w-32 rounded-sm" />
        </div>
        <span class="sr-only">正在载入本月结算</span>
      </section>
    </template>

    <template v-else-if="page.error.value">
      <section class="page-x pt-10">
        <p class="text-[0.9375rem] text-danger">{{ page.error.value }}</p>
        <Button variant="outline" class="mt-4" @click="reload">重新载入</Button>
      </section>
    </template>

    <template v-else>
      <LedgerSettlement
        :expense-cents="totals ? totals.expenseCents : null"
        :income-cents="totals ? totals.incomeCents : null"
        :balance-cents="totals ? totals.balanceCents : null"
      />

      <!-- 日均支出。只在当月且有数据时给 —— 对一个还没过完的月份，
           日均是「到目前为止的日均」，说清楚比不说好。 -->
      <p
        v-if="averageLabel && totals && totals.count > 0"
        class="page-x pt-3.5 text-[0.75rem] text-ink-faint"
      >
        <template v-if="isCurrentMonth">本月日均支出</template>
        <template v-else>当月日均支出</template>
        <span class="num ml-1.5 text-ink-soft">{{ averageLabel }}</span>
        <span class="ml-1.5">· 共 {{ totals.count }} 笔</span>
      </p>

      <section class="page-x mt-9" aria-labelledby="overview-recent">
        <div class="flex items-baseline justify-between gap-4">
          <h2 id="overview-recent" class="ledger-section-title">最近几笔</h2>
          <RouterLink
            v-if="totals && totals.count > 0"
            :to="{ name: 'ledger' }"
            class="text-[0.75rem] text-ink-soft underline decoration-dotted underline-offset-2"
          >
            全部流水
          </RouterLink>
        </div>
        <div class="rule-t mt-2.5"></div>
      </section>

      <LedgerEmpty
        v-if="recent.length === 0"
        :headline="isCurrentMonth ? '本月还没有记过一笔。' : `${monthKeyLabel(month)}没有记过一笔。`"
        hint="点下方中间的「记一笔」，第一笔就会出现在这里。"
      />

      <!--
        最近几笔放在一个不分组的日结容器里（date 取最后一笔的日期），
        以复用条目行与结算线的形制。这里刻意不画日计 ——
        这只是一个「最近」的切片，不是一个完整的日子。
      -->
      <div v-else class="mt-1">
        <LedgerRow
          v-for="transaction in recent"
          :key="transaction.id"
          :title="transaction.kind === 'transfer' ? '转账' : (transaction.categoryName ?? '未分类')"
          :meta="
            [
              transaction.kind === 'transfer'
                ? `${transaction.accountName ?? '—'} → ${transaction.toAccountName ?? '—'}`
                : transaction.accountName,
              transaction.note,
            ]
              .filter(Boolean)
              .join(' · ')
          "
          :amount-cents="
            transaction.kind === 'expense' ? -transaction.amountCents : transaction.amountCents
          "
          :kind="transaction.kind"
          :icon="transaction.categoryIcon"
          clickable
          @click="openTxnSheetForEdit(transaction)"
        />
      </div>

      <p v-if="recent.length > 0" class="page-x pt-2 text-[0.75rem] text-ink-faint">
        点任意一笔可以修改。
      </p>
    </template>
  </div>
</template>
