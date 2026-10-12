<script setup lang="ts">
/**
 * 统计。
 *
 * ── 图在这里是被逼出来的，不是被选出来的 ──
 *
 * 这套设计只有一种颜色：黑。热敏打印机只有「烧」和「不烧」两种状态，
 * 没有第三种可以拿来区分两组数据的输出。所以饼图不是「不用」——
 * 是**没有可用的手段**。
 *
 * 剩下的物理量只有长度与面积，而长度更好读：眼睛比较两条同起点同粗细的
 * 水平线，比比较两个不同位置的角度准得多。于是：
 *
 *   分类占比 → 横向墨条 + 浅色轨道（它是「占全部的多少」）
 *   月度趋势 → 横向墨条，无轨道（它是「比最多的那个月小多少」）
 *   每日分布 → 一列细墨柱（31 个点，只给形状，不给数字）
 *
 * 占比与趋势都是一条横线，但尺度含义完全不同：前者相对「各项之和」，
 * 后者相对「最大的那个月」。画成同一个样子，读者会以为最高的那个月占了 100%。
 *
 * 区分手段有三个：
 *   1. 占比有浅色轨道；趋势没有轨道
 *   2. 占比每条都标百分比；趋势只用一行小字给出最高月的金额
 *   3. 排序不同：占比按金额降序，趋势按月份升序
 *
 * ── 为什么趋势不用柱状图 ──
 *
 * 试过：6 根柱子，每根约 50px 宽，而「17,787.50」在等宽字体下需要 54px。
 * 要么把金额转 90 度（读起来要歪头），要么砍掉金额只留形状 ——
 * 而金额正是这本账簿的主角，为了好看砍掉它不划算。
 */
import { computed, ref, watch } from 'vue'
import type { StatsResponse, TrendPointDto } from '@shared/contracts'
import { useResource } from '@/composables/useResource'
import { useLedgerStore } from '@/stores/ledger'
import { formatYuan, formatYuanWithSymbol } from '@/lib/money'
import { monthPeriodLabel, monthShortName, receiptCode, toMonthKey } from '@/lib/date'
import { queries } from '@/lib/queries'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import InkBar from '@/components/receipt/InkBar.vue'
import ReceiptFoot from '@/components/receipt/ReceiptFoot.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'

type Side = 'expense' | 'income'

const month = ref(toMonthKey(new Date()))
const ledger = useLedgerStore()
/**
 * 口径开关放在页面抬头，一处控制它下面全部三个分析版块。
 *
 * 不能把开关放进「分类占比」那张小票里却同时控制趋势与分布：
 * 一个控件影响三个互相看不见的地方，用户改完之后不会知道
 * 自己刚刚还改了什么。
 *
 * 「月结」那张不受它影响 —— 它本来就同时给出支出与收入。
 */
const side = ref<Side>('expense')

/**
 * ★ 月份与它对应的数据绑成一个不可分的整体。
 *
 * 分开存（一个 month ref + 一个 stats ref）就会出现这样一个窗口：
 * 抬头已经换成 10 月，而下面的数字还是 9 月的 ——
 * 两个数字都「看起来对」，而且永远不会自愈。
 */
/*
 * 统计窗口的月数。它同时是缓存键的一部分 —— 两处必须是同一个值，
 * 所以写成常量，而不是在两个地方各写一个 6。
 */
const STATS_MONTHS = 6

const page = useResource(
  async () => {
    const requested = month.value
    const stats = await queries.stats(requested, STATS_MONTHS)
    return { month: requested, stats }
  },
  // 缓存键。含月份与窗口月数。
  () => `stats:${month.value}:${STATS_MONTHS}`,
)

const stats = computed<StatsResponse | null>(() =>
  page.data.value !== null && page.data.value.month === month.value ? page.data.value.stats : null,
)

/**
 * 看的是不是当前这个月。
 *
 * 「本月」这几个字在下面若干标签里出现过，而翻到历史月份时它们全是错的 ——
 * 同一屏上抬头徽章已经写着「历史」，正文却还在说本月。
 */
const isCurrentMonth = computed(() => month.value === toMonthKey(new Date()))

const code = computed(() => receiptCode(month.value))
const isEmpty = computed(() => stats.value !== null && stats.value.totals.count === 0)

const shares = computed(() =>
  stats.value === null ? [] : side.value === 'expense' ? stats.value.expenseByCategory : stats.value.incomeByCategory,
)

/** 当前口径下某一笔金额的选取，全页只有这一处判断方向 */
function amountOf(point: { expenseCents: number; incomeCents: number }): number {
  return side.value === 'expense' ? point.expenseCents : point.incomeCents
}

const trendPeak = computed(() => Math.max(1, ...(stats.value?.monthlyTrend ?? []).map(amountOf)))
const dailyPeak = computed(() => Math.max(1, ...(stats.value?.daily ?? []).map(amountOf)))
const daysWithActivity = computed(
  () => stats.value?.daily.filter((day) => amountOf(day) > 0).length ?? 0,
)

/**
 * ★ 这个标签必须跟着口径走。
 *
 * `daysWithActivity` 用的是 `amountOf`，而 `amountOf` 随 `side` 变 ——
 * 支出 tab 数 `expenseCents > 0`，收入 tab 数 `incomeCents > 0`。
 * 而它原先的标签写死了「有记录的天数」。实测 2026-10：
 * 支出 tab 显示 **10**，切到「按收入」显示 **1** ——
 * 同一句话、同一个位置、差十倍。
 *
 * 更坏的是流水页的卷头条也写着「10 天有记录」，而那里数的是
 * 「当天有任何一笔」（含转账，两个方向都算）。
 * 所以两处的「有记录」本来就不是同一件事，却用了同一个词 ——
 * **账本最不能犯的错就是同一件事两个数字，而这里正好反过来：
 * 两个不同的数字共用一个名字。**
 *
 * 把限定词写进标签就够了：谁也不需要去解释两份口径的差别，
 * 因为两个词本来就不一样。
 */
const daysWithActivityLabel = computed(() =>
  (isCurrentMonth.value ? '本月' : '') +
  (side.value === 'expense' ? '消费天数' : '收入天数'),
)

/** 最高的一天。并列时取最早的那天（先花掉的钱先说话）。 */
const peakDay = computed(() => {
  const days = stats.value?.daily ?? []
  let best: { date: string; value: number } | null = null
  for (const day of days) {
    const value = amountOf(day)
    if (value > 0 && (best === null || value > best.value)) best = { date: day.date, value }
  }
  return best
})

/** 支出最少的一天，只在有支出的那些天里取。全月都没支出时为 null。 */
const leastDay = computed(() => {
  const days = stats.value?.daily ?? []
  let least: { date: string; value: number } | null = null
  for (const day of days) {
    const value = amountOf(day)
    if (value > 0 && (least === null || value < least.value)) least = { date: day.date, value }
  }
  return least
})

/** 这两个标签与 peakDay / leastDay 用的是同一个口径判断，必须跟着 tab 走 */
const peakDayLabel = computed(
  () => `${isCurrentMonth.value ? '本月' : ''}日${side.value === 'expense' ? '支出' : '收入'}最多的一天`,
)
const leastDayLabel = computed(
  () => `${isCurrentMonth.value ? '本月' : ''}日${side.value === 'expense' ? '支出' : '收入'}最少的一天`,
)

/**
 * 「最少」在两种情况下不显示：
 *
 *   1. 收入。收入通常一个月只有一两天，那两天里「最少的一天」不是一件
 *      值得知道的事，而只有一天时它和「最多的一天」是同一个数。
 *   2. 有数据的天数少于两天。此时最多与最少必然重合，
 *      两行显示同一个日子同一个金额，读起来像坏了。
 */
const showLeastDay = computed(() => side.value === 'expense' && daysWithActivity.value >= 2)

/** 当前口径的笔数。分类占比里每类都带笔数，加起来就是它。 */
const sideCount = computed(() => shares.value.reduce((sum, item) => sum + item.count, 0))

/** 平均单笔。没有笔数时为 null，不是 0 —— 零笔的「平均每笔」没有含义。 */
const averagePerTxn = computed(() =>
  sideCount.value === 0 ? null : Math.round(sideTotal.value / sideCount.value),
)

/** 储蓄率 = 结余 ÷ 收入。没有收入时无从谈起，返回 null。 */
const savingRate = computed(() => {
  const totals = stats.value?.totals
  if (!totals || totals.incomeCents <= 0) return null
  return totals.balanceCents / totals.incomeCents
})

const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日']

/**
 * 一周七天的合计，按周一到周日排。
 *
 * 'YYYY-MM-DD' 后面补 T00:00:00 是按本地时间解析。直接写
 * new Date('2026-10-01') 会被当成 UTC 零点，东八区下整整早一天，
 * 每一天的星期都会算错一格。
 */
const byWeekday = computed(() => {
  const totals = [0, 0, 0, 0, 0, 0, 0]
  for (const day of stats.value?.daily ?? []) {
    totals[new Date(`${day.date}T00:00:00`).getDay()] += amountOf(day)
  }
  return [...totals.slice(1), totals[0]].map((amountCents, i) => ({
    label: WEEKDAY_LABELS[i]!,
    amountCents,
  }))
})

const weekdayPeak = computed(() => Math.max(1, ...byWeekday.value.map((w) => w.amountCents)))

const weekdayHasActivity = computed(() => byWeekday.value.some((w) => w.amountCents > 0))

/** 星期分布里最高的那天。并列时取靠前的那个（周一在前）。 */
const weekdayTop = computed(() =>
  byWeekday.value.reduce((best, w) => (w.amountCents > best.amountCents ? w : best)),
)

const sideTotal = computed(() =>
  stats.value === null ? 0 : side.value === 'expense' ? stats.value.totals.expenseCents : stats.value.totals.incomeCents,
)

/**
 * 环比。支出与收入各算一份 —— 「月结」那张小票同时给出两个方向，
 * 只给支出做环比会让读者以为收入没有可比数据。
 *
 * 返回 null 表示「没有上月可比较」。服务端已经把它与「上月是 0」分开了
 * （一笔都没有时 `previous` 是 null），这里不能又合起来：
 * 上月一笔都没有时，「本月比上月多了 100%」是一句编出来的话。
 */
function compareAgainstPrevious(point: TrendPointDto | null, which: Side): { ratio: number; previousMonth: string } | null {
  if (point === null || stats.value === null) return null
  const before = which === 'expense' ? point.expenseCents : point.incomeCents
  if (before === 0) return null
  return {
    ratio: ((which === 'expense' ? stats.value.totals.expenseCents : stats.value.totals.incomeCents) - before) / before,
    previousMonth: point.month,
  }
}

const expenseComparison = computed(() => compareAgainstPrevious(stats.value?.previous ?? null, 'expense'))
const incomeComparison = computed(() => compareAgainstPrevious(stats.value?.previous ?? null, 'income'))

/**
 * 拉数据。
 *
 * useResource 是**被动**的：它把 load 交出来，但不会自己调 ——
 * 什么时候拉、因为什么重拉，只有视图知道。漏了这一段的症状是
 * 页面永久停在「正在读取…」，而不是报错。
 */
function reload(): void {
  void page.load()
}

watch(month, reload, { immediate: true })

// 记完一笔之后回到统计页，数字必须是新的
watch(() => ledger.revision, reload)

/** 占比一位小数就够。第二位在小票宽度的数字列里只会制造噪声。 */
function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function signedPercent(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '\u2212' : ''
  return `${sign}${(Math.abs(value) * 100).toFixed(1)}%`
}
</script>

<template>
  <div class="px-3 pt-4 pb-6">
    <!--
      一行装下三样东西。页面名字由下面小票的抬头显示，所以这里只留一个
      给读屏用的 h1；口径开关收成一个分段控件，跟月份选择器并排。
      它只是切换视角，不是这一页的主角，原来两个 44px 的等宽按钮占掉了
      首屏一大块。
    -->
    <header class="mb-3 flex items-center justify-between gap-3 px-2">
      <h1 class="sr-only">统计</h1>

      <div
        class="flex rounded-[6px] border border-ink/25 p-0.5"
        role="tablist"
        aria-label="统计口径"
      >
        <button
          v-for="option in (['expense', 'income'] as const)"
          :key="option"
          type="button"
          role="tab"
          :aria-selected="side === option"
          class="h-8 rounded-[4px] px-3 text-[0.75rem] leading-none transition-colors focus-visible:[outline-offset:-2px]"
          :class="side === option ? 'bg-ink font-medium text-paper' : 'text-ink-soft'"
          @click="side = option"
        >
          {{ option === 'expense' ? '按支出' : '按收入' }}
        </button>
      </div>

      <MonthSwitcher v-model="month" />
    </header>

    <!-- 错误态必须排在空态前面：「没拿到数据」与「没有数据」是两件事 -->
    <div v-if="page.error.value" class="px-2">
      <ReceiptPaper>
        <ReceiptHead title="读取失败" :code="code" />
        <p class="alert mt-4">{{ page.error.value }}</p>
        <Button variant="outline" class="mt-4 w-full" @click="page.load()">重试</Button>
      </ReceiptPaper>
    </div>

    <div v-else-if="page.initial.value || stats === null" class="px-3">
      <ReceiptPaper>
        <ReceiptHead title="统计" :subtitle="monthPeriodLabel(month)" :code="code" />
        <p class="machine py-8 text-center">正在读取…</p>
      </ReceiptPaper>
    </div>

    <div v-else :key="month" class="space-y-6">

      <!-- ── 分类占比 ─────────────────────────────────────────────── -->
      <ReceiptPaper>
        <ReceiptHead
          title="分类占比"
          :subtitle="monthPeriodLabel(month)"
          align="between"
          :code="`${code}-S`"
        />

        <div class="mt-4">
          <ReceiptRule variant="perf" />
        </div>

        <p v-if="isEmpty" class="machine py-8 text-center leading-relaxed">
          {{ monthPeriodLabel(month) }}一笔都没有记
        </p>

        <p v-else-if="shares.length === 0" class="machine py-8 text-center leading-relaxed">
          这个月没有{{ side === 'expense' ? '支出' : '收入' }}
        </p>

        <ul v-else class="space-y-4 pt-4">
          <li v-for="item in shares" :key="item.categoryId ?? 'uncategorized'">
            <div class="flex items-baseline justify-between gap-3">
              <span class="truncate text-[0.9375rem] leading-tight text-ink">{{ item.name }}</span>
              <span class="num shrink-0 text-[0.9375rem] leading-tight text-ink">
                {{ formatYuan(item.amountCents) }}
              </span>
            </div>

            <div class="mt-1.5 flex items-center gap-2">
              <InkBar
                class="flex-1"
                :value="item.share"
                :label="`${item.name} 占${side === 'expense' ? '支出' : '收入'}的 ${percent(item.share)}`"
              />
              <!-- 比例数独占一列，等宽字体让它们能竖着比 —— 这正是数字列的价值 -->
              <span class="num w-12 shrink-0 text-right text-[0.75rem] leading-none text-ink-soft">
                {{ percent(item.share) }}
              </span>
            </div>
          </li>
        </ul>

        <template v-if="shares.length > 0">
          <div class="mt-4">
            <ReceiptRule variant="solid" />
          </div>
          <div class="flex justify-between gap-3 pt-2">
            <span class="machine">合计</span>
            <span class="num text-[0.875rem] text-ink">{{ formatYuan(sideTotal) }}</span>
          </div>
        </template>
      </ReceiptPaper>

      <!-- ── 月度趋势 ─────────────────────────────────────────────── -->
      <ReceiptPaper>
        <ReceiptHead
          title="月度趋势"
          :subtitle="`近 ${stats.monthlyTrend.length} 个月`"
          align="between"
          :code="`${code}-T`"
        />

        <div class="mt-4">
          <ReceiptRule variant="perf" />
        </div>

        <ul class="space-y-3 pt-4">
          <li v-for="point in stats.monthlyTrend" :key="point.month">
            <div class="flex items-baseline justify-between gap-3">
              <span
                class="text-[0.875rem] leading-tight"
                :class="point.month === month ? 'text-ink' : 'text-ink-soft'"
              >
                {{ monthShortName(point.month) }}
                <!--
                  不加中点分隔符。
                  「·」在这套设计里是一个有明确职责的字符：它只用来连接
                  次级信息行里的「账户 · 备注」（见 DayReceipt）。
                  在这里再用一次，那个约定就不再成立 —— 而一个只在一个地方
                  成立的约定，下次改动时没人会记得。
                -->
                <span v-if="point.month === month && isCurrentMonth" class="machine ml-1.5">本月</span>
              </span>
              <span
                class="num text-[0.875rem] leading-tight"
                :class="point.month === month ? 'text-ink' : 'text-ink-soft'"
              >
                {{ formatYuan(amountOf(point)) }}
              </span>
            </div>
            <InkBar
              class="mt-1.5"
              :height="4"
              :value="amountOf(point) / trendPeak"
              :label="`${monthShortName(point.month)}${side === 'expense' ? '支出' : '收入'}`"
            />
          </li>
        </ul>

        <div class="mt-4">
          <ReceiptRule variant="perf" />
        </div>

        <p class="machine pt-3 leading-relaxed">
          最高月{{ side === 'expense' ? '支出' : '收入' }}{{ formatYuanWithSymbol(trendPeak) }}
        </p>

        <div class="mt-4">
          <ReceiptRule variant="solid" />
        </div>

        <div class="space-y-2 pt-3 text-[0.875rem]">
          <div class="flex justify-between gap-3">
            <span class="text-ink-soft">{{ isCurrentMonth ? '本月笔数' : '笔数' }}</span>
            <span class="num text-ink">{{ stats.totals.count }}</span>
          </div>
          <div v-if="!isEmpty" class="flex justify-between gap-3">
            <span class="text-ink-soft">日均支出</span>
            <span class="num text-ink">{{ formatYuan(stats.averageDailyExpenseCents) }}</span>
          </div>
          <div v-if="averagePerTxn !== null" class="flex justify-between gap-3">
            <span class="text-ink-soft">平均单笔</span>
            <span class="num text-ink">{{ formatYuan(averagePerTxn) }}</span>
          </div>
          <div v-if="savingRate !== null" class="flex justify-between gap-3">
            <span class="text-ink-soft">储蓄率</span>
            <span class="num text-ink">{{ signedPercent(savingRate) }}</span>
          </div>
          <template v-if="expenseComparison">
            <div class="flex justify-between gap-3">
              <span class="text-ink-soft">支出比上月</span>
              <span class="num text-ink">{{ signedPercent(expenseComparison.ratio) }}</span>
            </div>
          </template>
          <template v-if="incomeComparison">
            <div class="flex justify-between gap-3">
              <span class="text-ink-soft">收入比上月</span>
              <span class="num text-ink">{{ signedPercent(incomeComparison.ratio) }}</span>
            </div>
          </template>
        </div>
      </ReceiptPaper>

      <!-- ── 每日分布 ─────────────────────────────────────────────── -->
      <ReceiptPaper>
        <ReceiptHead
          title="每日分布"
          :subtitle="monthPeriodLabel(month)"
          align="between"
          :code="`${code}-D`"
        />

        <div class="mt-4">
          <ReceiptRule variant="perf" />
        </div>

        <!--
          31 个细墨柱。
          这里刻意**不给**每一天标数字：31 个数字在手机宽的小票上只会连成
          一片噪声，而它要回答的问题只是「钱集中在上半月还是下半月」。
          形状能回答，数字反而挡路。
        -->
        <div
          class="mt-5 flex h-16 items-end gap-px"
          role="img"
          :aria-label="`${monthPeriodLabel(month)}每日${side === 'expense' ? '支出' : '收入'}分布，共 ${daysWithActivity} 天有记录，最高的一天是 ${peakDay ? Number(peakDay.date.slice(8, 10)) + ' 日' : '无'}`"
        >
          <div
            v-for="day in stats.daily"
            :key="day.date"
            class="min-h-[2px] flex-1"
            :class="amountOf(day) > 0 ? 'bg-ink' : 'bg-rule-soft'"
            :style="{ height: `${Math.max(2, (amountOf(day) / dailyPeak) * 100)}%` }"
          />
        </div>

        <div class="mt-1.5 flex justify-between gap-3">
          <!--
            两端各一个。写成一整串「1 日 — 31 日」的时候它是靠左排的，
            于是「31 日」落在图表中间，和它下面那根柱子对不上。
          -->
          <span class="machine">1 日</span>
          <span class="machine">{{ stats.daily.length }} 日</span>
        </div>

        <div class="mt-4">
          <ReceiptRule variant="solid" />
        </div>

        <div class="space-y-2 pt-3 text-[0.875rem]">
          <div class="flex justify-between gap-3">
            <span class="text-ink-soft">{{ daysWithActivityLabel }}</span>
            <span class="num text-ink">{{ daysWithActivity }} / {{ stats.daily.length }}</span>
          </div>
          <div v-if="peakDay" class="flex justify-between gap-3">
            <span class="text-ink-soft">{{ peakDayLabel }}</span>
            <span class="num text-ink">
              {{ Number(peakDay.date.slice(8, 10)) }} 日 · {{ formatYuan(peakDay.value) }}
            </span>
          </div>
          <div v-else class="flex justify-between gap-3">
            <span class="text-ink-soft">{{ peakDayLabel }}</span>
            <span class="num text-ink-soft">—</span>
          </div>
          <div v-if="showLeastDay && leastDay" class="flex justify-between gap-3">
            <span class="text-ink-soft">{{ leastDayLabel }}</span>
            <span class="num text-ink">
              {{ Number(leastDay.date.slice(8, 10)) }} 日 · {{ formatYuan(leastDay.value) }}
            </span>
          </div>
        </div>
      </ReceiptPaper>

      <!-- ── 星期分布 ─────────────────────────────────────────────── -->
      <ReceiptPaper>
        <ReceiptHead
          title="星期分布"
          :subtitle="monthPeriodLabel(month)"
          align="between"
          :code="`${code}-W`"
        />

        <div class="mt-4">
          <ReceiptRule variant="perf" />
        </div>

        <div
          class="mt-5 flex h-16 items-end gap-1.5"
          role="img"
          :aria-label="`${monthPeriodLabel(month)}按星期统计的${side === 'expense' ? '支出' : '收入'}`"
        >
          <div
            v-for="day in byWeekday"
            :key="day.label"
            class="flex min-h-[2px] flex-1 items-end"
            :style="{ height: `max(2px, ${(day.amountCents / weekdayPeak) * 100}%)` }"
          >
            <div
              class="w-full"
              :class="day.amountCents > 0 ? 'bg-ink' : 'bg-rule-soft'"
              :style="{ height: '100%' }"
            />
          </div>
        </div>

        <!-- 七个标签也按 flex-1 排，与上面七根柱子一一对齐 -->
        <div class="mt-1.5 flex gap-1.5">
          <span
            v-for="day in byWeekday"
            :key="day.label"
            class="machine flex-1 text-center"
            :class="day.amountCents > 0 ? 'text-ink' : ''"
          >
            {{ day.label }}
          </span>
        </div>

        <div class="mt-4">
          <ReceiptRule variant="perf" />
        </div>

        <p v-if="weekdayHasActivity" class="machine pt-3 leading-relaxed">
          {{ side === 'expense' ? '花得最多的是周' : '收入最多的是周' }}{{ weekdayTop.label }}
        </p>
        <p v-else class="machine pt-3 leading-relaxed">这个月没有{{ side === 'expense' ? '支出' : '收入' }}</p>
      </ReceiptPaper>

      <!--
        票脚要落在纸里。它是一张汇总条：道谢、统计区间、以及那枚条码 ——
        条码是小票这个东西的收尾，裸在台面上就不成立了。
      -->
      <ReceiptPaper>
        <ReceiptFoot
          :code="`STATS-${code}`"
          greeting="以上"
          :lines="[`统计区间 ${stats.from} 至 ${stats.to}`, '金额单位：元']"
        />
      </ReceiptPaper>
    </div>
  </div>
</template>
