<script setup lang="ts">
/**
 * 流水 —— 一天一张小票，从上往下贴。
 *
 * ── 台面与票面的分工 ──
 *
 * 台面（灰底）上只放**能改变状态的东西**：月份翻页。
 * 票面上只放**记录**：这一卷票覆盖哪段时间、共几笔，以及每一天的明细。
 *
 * 这个分界解决了两件曾经同时出问题的事：
 *
 *   1. **月份说了两遍。** 原先台面上有一个 1.75rem 的大「十月」，
 *      旁边紧挨着一个也写着「十月」的切换器。现在月份只在卷头条上印一次，
 *      切换器只剩箭头 —— 控件不重复内容。
 *
 *   2. **合计与概览页重复，而且不是小票的样子。** 原来台面上摊着
 *      支出/收入/结余三栏数字，与概览页的月结小票完全重叠，
 *      还长成一个网页小组件的样子，夹在一叠纸中间很割裂。
 *      现在换成卷头条：只回答「这一卷是什么」——哪个月、共几笔。
 *      **一个金额都不出现**，所以不可能和概览重复。
 *
 * ── 关于截断 ──
 *
 * 列表有上限，某个月记满 600 笔时只会显示 500 笔。这件事必须说出来，
 * 否则用户会以为这个月只有 500 笔。提示就印在卷头条上 ——
 * 它本来就是「这一卷是什么」的说明。
 */
import { computed, ref, watch } from 'vue'
import DayReceipt from '@/components/DayReceipt.vue'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { openTxnSheetForEdit } from '@/composables/useTxnSheet'
import { useResource } from '@/composables/useResource'
import { monthPeriodLabel, toDateKey, toMonthKey } from '@/lib/date'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'

const ledger = useLedgerStore()

const month = ref(toMonthKey(new Date()))

const PAGE_SIZE = 500
const MAX_LIMIT = 1000
const limit = ref(PAGE_SIZE)

const page = useResource(async () => {
  const requested = month.value
  const requestedLimit = limit.value
  const [list, summary] = await Promise.all([
    queries.transactions({ month: requested, limit: requestedLimit }),
    queries.summary(requested),
  ])
  return { month: requested, list, summary }
})

const current = computed(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value : null,
)

const loadingCurrent = computed(() => current.value === null && page.error.value === null)
const atLimit = computed(() => current.value !== null && current.value.list.limit >= MAX_LIMIT)

/** 卷头条上的期间：2026 年 10 月 */
const periodLabel = computed(() => monthPeriodLabel(month.value))

/**
 * 卷头条上的说明。没有金额 —— 金额归概览页。
 *
 * ★ 用「有几天」而不是「几笔」作为主信息。
 *
 * 这是流水页独有的一个量：概览知道本月花了多少，统计知道钱花在哪几天，
 * 而只有流水页能回答「这个月我漏记了哪几天」—— 而那是记账的人真正在意的事。
 * 「28 笔 / 12 天」和「28 笔 / 28 天」是完全不同的两个账本。
 */
const rollMeta = computed(() => {
  const list = current.value?.list
  if (!list || list.totalCount === 0) return null

  const parts = [`${list.days.length} 天有记录`, `共 ${list.totalCount} 笔`]
  if (list.hasMore) parts.push(`当前显示最近 ${list.limit} 笔`)
  return parts.join(' · ')
})

/**
 * 记账覆盖条：当月每一天一个小方格，有记录的是实心。
 *
 * 它与统计页的「每日分布」不是同一件事，而这正是它值得存在的理由：
 * 那个是**柱状图**（高度 = 金额，回答「钱在哪天花掉的」），
 * 这个是**二值方格**（有或没有，回答「哪几天我忘了记」）。
 * 信息不重叠，形状也一眼分得开。
 */
const coverage = computed(() => {
  const list = current.value?.list
  if (!list) return []

  const withRecords = new Set(list.days.map((day) => day.date))
  const [yearPart, monthPart] = month.value.split('-').map(Number) as [number, number]
  const dayCount = new Date(Date.UTC(yearPart, monthPart, 0)).getUTCDate()
  const today = toDateKey(new Date())

  return Array.from({ length: dayCount }, (_, index) => {
    const day = index + 1
    const date = `${month.value}-${String(day).padStart(2, '0')}`
    return {
      day,
      date,
      filled: withRecords.has(date),
      isToday: date === today,
      // 未来的日子用最淡的格：它们既没被漏记，也还没到
      isFuture: date > today,
    }
  })
})
const code = computed(() => month.value.replace('-', ''))

function reload(): void {
  void page.load()
}

/**
 * 换月份时把窗口重置回默认大小。
 * 否则在三月点过两次「显示更多」之后，四月会一上来就带着一个 1500 的 limit ——
 * 用户没在任何地方要求过这件事，而多出来的几百条会变成一次更慢的请求。
 */
watch(
  month,
  () => {
    limit.value = PAGE_SIZE
    reload()
  },
  { immediate: true },
)

watch(() => ledger.revision, reload)

/**
 * 「显示更多」必须显式重新载入。
 * 只改 `limit` 这个 ref 是不会发请求的 —— 它只在 fetcher 的闭包里被读，
 * 而 fetcher 只在 `load()` 里被调用。曾经就是这样：按钮点下去什么都不发生。
 */
function showMore(): void {
  limit.value = Math.min(limit.value + PAGE_SIZE, MAX_LIMIT)
  reload()
}
</script>

<template>
  <div class="px-3 pt-4 pb-6">
    <!-- ── 台面：页面身份与控件 ──────────────────────────────────────── -->
    <header class="mb-3 flex items-center justify-between gap-3 px-2">
      <h1 class="font-mono text-[0.9375rem] leading-none font-medium tracking-[0.2em] text-ink">
        流水
      </h1>
      <MonthSwitcher v-model="month" />
    </header>

    <!-- 骨架：与真实版面同形，加载完成后整页不会跳动 -->
    <template v-if="loadingCurrent">
      <ReceiptPaper tear="bottom" class="mb-6">
        <div class="flex flex-col items-center gap-2.5" aria-busy="true">
          <Skeleton class="h-4 w-28" />
          <Skeleton class="h-3 w-16" />
        </div>
      </ReceiptPaper>
      <ReceiptPaper>
        <div class="flex items-baseline justify-between gap-3">
          <Skeleton class="h-4 w-28" />
          <Skeleton class="h-3 w-16" />
        </div>
        <div class="mt-3 h-px bg-rule-soft"></div>
        <div class="space-y-2.5 py-3">
          <div v-for="n in 3" :key="n" class="flex justify-between gap-3">
            <Skeleton class="h-4" :style="{ width: `${30 + ((n * 17) % 30)}%` }" />
            <Skeleton class="h-4 w-16" />
          </div>
        </div>
      </ReceiptPaper>
      <span class="sr-only">正在打印流水</span>
    </template>

    <!-- 失败：给出重试，而不是留一块空白，也不说「还没有账」这种假话 -->
    <ReceiptPaper v-else-if="page.error.value">
      <p class="alert text-[0.875rem] leading-relaxed">{{ page.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="reload">重新载入</Button>
    </ReceiptPaper>

    <template v-else-if="current">
      <!-- ── 卷头条 ──────────────────────────────────────────────────
           这一卷票的起始：上沿是干净的切边（纸还没被撕），下沿才是齿。
           上面没有金额 —— 金额归概览页。

           ★ 它必须给出概览页与统计页都给不出的东西，否则就只是一块占地方的纸。
             概览知道「花了多少」，统计知道「钱花在哪几天」，
             而只有流水页能回答「**哪几天我忘了记**」—— 那就是下面这一条。
             记账的人真正在意的不是某天花了几十块，而是「我这个月有没有断」。 -->
      <ReceiptPaper tear="bottom">
        <div class="text-center">
          <p class="num text-[0.9375rem] leading-none font-medium text-ink">{{ periodLabel }}</p>
          <p v-if="rollMeta" class="machine mt-2 leading-none">{{ rollMeta }}</p>
        </div>

        <!-- 空态就长在这张票上。
             原先它是另起一张票，于是屏幕上同时出现「共 0 笔」与
             「还没有记过一笔」—— 同一件事说两遍，还多占一张纸。 -->
        <template v-if="current.list.totalCount === 0">
          <div class="pt-4">
            <ReceiptRule variant="perf" />
          </div>
          <p class="pt-4 text-center text-[0.875rem] leading-relaxed text-ink-soft">
            这个月还没有记过一笔
          </p>
          <p class="pt-2 text-center text-[0.75rem] leading-relaxed text-ink-faint">
            点下方中间的「记一笔」，第一笔就会出现在这里
          </p>
        </template>

        <!--
          记账覆盖条：当月每一天一道细墨，有记录的是实心。

          刻意**不做成可点的**：31 道墨条每道只有约 9px 宽，做成交互元素就会
          低于 24×24 的触摸目标门槛 —— 而一个点不准的按钮比一个不能点的图形
          更让人恼火。它要回答的问题（哪几天断了）看形状就够了。
        -->
        <template v-else>
          <div class="pt-4">
            <ReceiptRule variant="perf" />
          </div>

          <div
            class="flex items-end gap-[3px] pt-4"
            role="img"
            :aria-label="`${periodLabel}当月共 ${current.list.days.length} 天有记账`"
          >
            <div
              v-for="day in coverage"
              :key="day.date"
              class="h-4 flex-1"
              :class="
                day.filled ? 'bg-ink' : day.isFuture ? 'bg-rule-soft' : 'border border-rule'
              "
              :title="`${day.day} 日${day.filled ? ' 有记录' : ''}`"
            />
          </div>

          <div class="flex items-baseline justify-between pt-1.5">
            <span class="machine">1 日</span>
            <!--
              中间不再放计数。
              抬头已经写了「N 天有记录」，这里再写一遍「N / 31 天」是同一件事
              说两遍 —— 而重复的信息不仅占地方，还会让人以为两个数字可能不同，
              于是多看一瞳去校对它们。
              两端的「1 日 / 31 日」已经给出了尺度参照。
            -->
            <span class="machine">{{ coverage.length }} 日</span>
          </div>
        </template>
      </ReceiptPaper>

      <!-- 一天一张票。票与票之间的间距必须大于两侧齿高之和（2×5px），
           否则相邻两张票的齿会叠在一起。 -->
      <div v-if="current.list.totalCount > 0" class="mt-6 space-y-6">
        <DayReceipt
          v-for="group in current.list.days"
          :key="group.date"
          :group="group"
          @pick="openTxnSheetForEdit"
        />
      </div>

      <div v-if="current.list.hasMore" class="mt-6 px-2">
        <Button v-if="!atLimit" variant="outline" class="w-full" @click="showMore">
          显示更多（当前上限 {{ current.list.limit }} 笔）
        </Button>
        <p v-else class="machine leading-relaxed">
          单月最多显示 {{ MAX_LIMIT }} 笔。要看更早的记录请切换到上一个月。
        </p>
      </div>
    </template>

    <!-- 卷尾：这一卷到这里的记号 -->
    <div v-if="current && current.list.totalCount > 0" class="px-2 pt-6">
      <ReceiptRule variant="perf" />
      <p class="machine pt-3 text-center">{{ code }} 卷终</p>
    </div>
  </div>
</template>
