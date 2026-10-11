<script setup lang="ts">
/**
 * 流水 —— 账簿的账身。
 *
 * 结构完全照搬真账页：日期栏在左，成组的分录在右，日末画结算双横线。
 * 详见 LedgerDay.vue 里的说明。
 *
 * 这一页有一条硬规矩：**顶部显示的合计必须是全月合计**，而不是
 * 当前已加载那些条目的合计。列表有 500 条上限，某个月记满 600 笔时
 * 用户会看到 500 笔，如果合计也只是这 500 笔的合计，
 * 那么「流水页的合计」和「概览页的合计」会对不上，而两边都不解释为什么。
 * 所以这里用两个来源：列表（窗口）与 /api/summary（全月），
 * 并且当窗口被截断时明确说出来。
 */
import { computed, ref, watch } from 'vue'
import LedgerDay from '@/components/LedgerDay.vue'
import LedgerEmpty from '@/components/LedgerEmpty.vue'
import LedgerHead from '@/components/LedgerHead.vue'
import LedgerSettlement from '@/components/LedgerSettlement.vue'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { openTxnSheetForEdit } from '@/composables/useTxnSheet'
import { useResource } from '@/composables/useResource'
import { toMonthKey } from '@/lib/date'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'

const ledger = useLedgerStore()

const month = ref(toMonthKey(new Date()))

/**
 * 单次取多少条。
 * 上限 1000（服务端限制）。默认 500 大约覆盖 95% 的月份，
 * 而超出的月份是「翻不到底」而不是「看到错的数」—— 后者才不可接受。
 */
const limit = ref(500)

const list = useResource(() => queries.transactions({ month: month.value, limit: limit.value }))
const summary = useResource(() => queries.summary(month.value))

const year = computed(() => Number(month.value.slice(0, 4)))

/**
 * 被截断时，列表窗口的合计不等于全月合计。
 * 这时候顶部用 summary 的全月数，并在下面把「已显示多少条」说清楚。
 */
const totals = computed(() => {
  const source = summary.data.value?.totals ?? null
  if (source) return source
  return list.data.value?.totals ?? null
})

function reload(): void {
  void list.load()
  void summary.load()
}

/**
 * 换月份。
 *
 * 同时把窗口重置回默认大小：否则在三月点过两次「显示更多」之后，
 * 四月会一上来就带着一个 2000 的 limit —— 用户没在任何地方要求过这件事，
 * 而多出来的几百条会实打实地变成一次更慢的请求。
 */
watch(
  month,
  () => {
    limit.value = 500
    reload()
  },
  { immediate: true },
)

// 记一笔 / 改一笔 / 删一笔之后重新拉数据
watch(() => ledger.revision, reload)

const showMore = () => {
  limit.value = 1000
}
</script>

<template>
  <div>
    <LedgerHead :month="Number(month.slice(5, 7))" :year="year">
      <template #aside>
        <!-- 年份 + 翻页钮。月份本身已经由左侧的 h1 承担，这里不再重复。 -->
        <div class="flex items-center gap-2">
          <span class="num text-[0.8125rem] leading-none text-ink-faint">{{ year }}</span>
          <MonthSwitcher v-model="month" />
        </div>
      </template>
    </LedgerHead>

    <LedgerSettlement
      :expense-cents="totals ? totals.expenseCents : null"
      :income-cents="totals ? totals.incomeCents : null"
      :balance-cents="totals ? totals.balanceCents : null"
    />

    <!-- 首次加载：骨架 -->
    <div v-if="list.initial.value && list.loading.value" class="page-x pt-8" aria-busy="true">
      <div class="rule-t"></div>
      <div v-for="n in 6" :key="n" class="flex items-center gap-3 py-3.5">
        <Skeleton class="size-4 shrink-0 rounded-sm" />
        <Skeleton class="h-4 flex-1 rounded-sm" :style="{ width: `${40 + ((n * 13) % 40)}%` }" />
        <Skeleton class="h-4 w-16 shrink-0 rounded-sm" />
      </div>
      <span class="sr-only">正在载入流水</span>
    </div>

    <!-- 失败：给出重试，而不是留一块空白 -->
    <div v-else-if="list.error.value" class="page-x pt-10">
      <p class="text-[0.9375rem] text-danger">{{ list.error.value }}</p>
      <Button variant="outline" class="mt-4" @click="reload">重新载入</Button>
    </div>

    <LedgerEmpty
      v-else-if="list.data.value && list.data.value.totalCount === 0"
      headline="这个月还没有记过一笔。"
      hint="点下方中间的「记一笔」，第一笔就会出现在这里。"
    />

    <template v-else-if="list.data.value">
      <!-- 截断说明。放在列表上方而不是底部：用户应该在看数字之前就知道它不完整。 -->
      <p v-if="list.data.value.hasMore" class="page-x pt-4 text-[0.75rem] leading-relaxed text-ink-faint">
        这个月共 {{ list.data.value.totalCount }} 笔，当前显示最近
        {{ list.data.value.limit }} 笔。上面的合计是全月合计，不受此限制。
      </p>

      <div class="mt-4">
        <LedgerDay
          v-for="group in list.data.value.days"
          :key="group.date"
          :group="group"
          @pick="openTxnSheetForEdit"
        />
      </div>

      <div v-if="list.data.value.hasMore" class="page-x pt-5">
        <Button variant="outline" class="w-full" @click="showMore">
          显示更多（当前上限 {{ list.data.value.limit }}）
        </Button>
      </div>
    </template>
  </div>
</template>
