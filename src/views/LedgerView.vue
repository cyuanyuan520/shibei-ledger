<script setup lang="ts">
/**
 * 流水 —— 账簿的账身。
 *
 * 结构完全照搬真账页：日期栏在左，成组的分录在右，日末画结算双横线。
 * 详见 LedgerDay.vue 里的说明。
 *
 * ── 这一页的数据取法 ──
 *
 * 顶部显示的合计必须是**全月合计**，而不是当前已加载那些条目的合计：
 * 列表有上限，某个月记满 600 笔时用户会看到 500 笔，如果合计也只是这 500 笔的，
 * 「流水页的合计」和「概览页的合计」就会对不上，而两边都不解释为什么。
 * 所以这里同时要两个来源：列表（窗口）与 /api/summary（全月）。
 *
 * 但两个独立请求会带来比「数字对不上」更隐蔽的问题：
 * 月份是同步变化的，而两个响应各自异步到达，于是屏幕上完全可能出现
 * 「四月的抬头 + 四月的合计 + 三月的流水」。而且 useResource 的竞态守卫
 * 拦不住这个 —— 它保证「后发的请求不被先发的覆盖」，但守卫的是结果，
 * 不是「结果与抬头的关系」。
 *
 * 所以这里把**月份与它的两个载荷绑成一个不可分离的单元**：
 * 它们要么一起更新，要么一起不更新。任何一方还没跟上时，
 * 页面显示骨架而不是一个自信的错数字。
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

/** 单次取多少条。服务端上限 1000。 */
const PAGE_SIZE = 500
const MAX_LIMIT = 1000
const limit = ref(PAGE_SIZE)

/**
 * 月份 + 列表 + 全月合计，作为一个整体。
 *
 * `requested` 在**发出请求的那一刻**固定下来，所以这个单元自己知道
 * 它属于哪个月 —— 这正是「四月的抬头配三月的数字」不成立的依据。
 */
const page = useResource(async () => {
  const requested = month.value
  const requestedLimit = limit.value
  const [list, summary] = await Promise.all([
    queries.transactions({ month: requested, limit: requestedLimit }),
    queries.summary(requested),
  ])
  return { month: requested, list, summary }
})

/** 当前月份的完整数据；月份对不上时为 null（说明还在等新月份的响应） */
const current = computed(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value : null,
)

const totals = computed(() => current.value?.summary.totals ?? null)

/**
 * 是否正在等「当前月份」的数据。
 *
 * 首次加载与切月份走同一条路径 —— 切月份时用户看到的应当是骨架，
 * 而不是上一个月的整页内容配上新月份的抬头。冷启动的 Neon 上这个窗口
 * 可以有 3 秒以上，足够让一个自信的错数字被当成真的。
 */
const loadingCurrent = computed(() => current.value === null && page.error.value === null)

/** 已到单月显示上限，再点也没有意义 */
const atLimit = computed(() => current.value !== null && current.value.list.limit >= MAX_LIMIT)

const year = computed(() => Number(month.value.slice(0, 4)))

function reload(): void {
  void page.load()
}

/**
 * 换月份时把窗口重置回默认大小。
 *
 * 否则在三月点过两次「显示更多」之后，四月会一上来就带着一个 1500 的 limit ——
 * 用户没在任何地方要求过这件事，而多出来的几百条会实打实地变成一次更慢的请求。
 */
watch(
  month,
  () => {
    limit.value = PAGE_SIZE
    reload()
  },
  { immediate: true },
)

// 记一笔 / 改一笔 / 删一笔之后重新拉数据
watch(() => ledger.revision, reload)

/**
 * 「显示更多」。
 *
 * 必须显式重新载入 —— 只改 `limit` 这个 ref 是不会发请求的：
 * 它只在 fetcher 的闭包里被读，而 fetcher 只在 `load()` 里被调用。
 * 曾经就是这样：按钮点下去什么都不发生，标签上的数字也不变，
 * 而超过 500 笔的月份用户永远只能看到最近 500 条。
 */
function showMore(): void {
  limit.value = Math.min(limit.value + PAGE_SIZE, MAX_LIMIT)
  reload()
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

    <!-- 首次加载与切月份：骨架。同形的横线，不是一块灰板。 -->
    <div v-if="loadingCurrent" class="page-x pt-8" aria-busy="true">
      <div class="rule-t"></div>
      <div v-for="n in 6" :key="n" class="flex items-center gap-3 py-3.5">
        <Skeleton class="size-4 shrink-0 rounded-sm" />
        <Skeleton class="h-4 flex-1 rounded-sm" :style="{ width: `${40 + ((n * 13) % 40)}%` }" />
        <Skeleton class="h-4 w-16 shrink-0 rounded-sm" />
      </div>
      <span class="sr-only">正在载入流水</span>
    </div>

    <!-- 失败：给出重试，而不是留一块空白，也不说「还没有账」这种假话 -->
    <div v-else-if="page.error.value" class="page-x pt-10">
      <p class="text-[0.9375rem] text-danger">{{ page.error.value }}</p>
      <Button variant="outline" class="mt-4" @click="reload">重新载入</Button>
    </div>

    <LedgerEmpty
      v-else-if="current && current.list.totalCount === 0"
      headline="这个月还没有记过一笔。"
      hint="点下方中间的「记一笔」，第一笔就会出现在这里。"
    />

    <template v-else-if="current">
      <!--
        截断说明。放在列表上方而不是底部：用户应该在看数字之前就知道它不完整。
        这里能说「上面的合计是全月合计」是因为它确实来自 /api/summary ——
        如果当初让 totals 退回到被截断窗口的合计上，这句话就变成了一句谎话。
      -->
      <p
        v-if="current.list.hasMore"
        class="page-x pt-4 text-[0.75rem] leading-relaxed text-ink-faint"
      >
        这个月共 {{ current.list.totalCount }} 笔，当前显示最近
        {{ current.list.limit }} 笔。上面的合计是全月合计，不受此限制。
      </p>

      <div class="mt-4">
        <LedgerDay
          v-for="group in current.list.days"
          :key="group.date"
          :group="group"
          @pick="openTxnSheetForEdit"
        />
      </div>

      <div v-if="current.list.hasMore" class="page-x pt-5">
        <Button v-if="!atLimit" variant="outline" class="w-full" @click="showMore">
          显示更多（当前上限 {{ current.list.limit }}）
        </Button>
        <p v-else class="text-[0.75rem] leading-relaxed text-ink-faint">
          单月最多显示 {{ MAX_LIMIT }} 笔。要看更早的记录，
          可以切换到上一个月；上面的合计始终是全月合计。
        </p>
      </div>
    </template>
  </div>
</template>
