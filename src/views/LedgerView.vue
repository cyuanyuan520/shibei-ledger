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
import { ChevronDown } from '@lucide/vue'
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

/** 当月的日历格：每一天一格，带星期对齐。 */
interface CoverageDay {
  day: number
  date: string
  filled: boolean
  isToday: boolean
  isFuture: boolean
  /** 这一天之前要空几格才能让第 1 天落在正确的星期上（周一为一周之首） */
  leading: number
}

/**
 * 记账覆盖：当月每一天一格。
 *
 * 它与统计页的「每日分布」不是同一件事，而这正是它值得存在的理由：
 * 那个是**柱状图**（高度 = 金额，回答「钱在哪天花掉的」），
 * 这个是**二值格**（有或没有，回答「哪几天我忘了记」）。
 * 信息不重叠，形状也一眼分得开。
 *
 * ── 为什么默认是细条、点开才变日历 ──
 *
 * 细条给出了「这个月的形状」—— 有没有断、断得早还是断得晚，
 * 一眼就能看出来，代价是十几个像素高。而它的代价是**读不出具体是哪天**：
 * 缺口在第 7 格还是第 8 格，眼睛数不过来。
 *
 * 所以两者并存：细条是概览（常驻、不占地方），日历是细节（点开、能定位）。
 * 不做成「默认就展开」是因为日记账本来就高的月份，再多一块日历会把
 * 真正的内容推到屏幕外 —— 而这里的第一职责是看流水。
 */
const coverage = computed<CoverageDay[]>(() => {
  const list = current.value?.list
  if (!list) return []

  const withRecords = new Set(list.days.map((day) => day.date))
  const [yearPart, monthPart] = month.value.split('-').map(Number) as [number, number]
  const dayCount = new Date(Date.UTC(yearPart, monthPart, 0)).getUTCDate()
  const today = toDateKey(new Date())

  // 周一为一周之首：把 JS 的 0=周日 换算成 0=周一
  const firstWeekday = new Date(Date.UTC(yearPart, monthPart - 1, 1)).getUTCDay()
  const leading = (firstWeekday + 6) % 7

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
      leading: index === 0 ? leading : 0,
    }
  })
})

/** 日历表头。周一排第一，与上面的 leading 算法配套。 */
const WEEKDAY_HEAD = ['一', '二', '三', '四', '五', '六', '日']

/**
 * 铺平成 7 列的格子数组：第 1 天之前的位置用 null 占位。
 *
 * 不靠 CSS 的 grid-column span 去偏移首行 —— 用 v-for 插一个跨列的元素会让
 * 「每格都是一个按钮」这件事变得不整齐，而下一行的第 1 格又要重新对齐。
 * 在数据里补 null 是一次性的，模板里只管渲染。
 */
const calendarCells = computed<Array<CoverageDay | null>>(() => {
  const days = coverage.value
  if (days.length === 0) return []
  const cells: Array<CoverageDay | null> = Array.from({ length: days[0]!.leading }, () => null)
  for (const day of days) cells.push(day)
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
})

/**
 * 连续记录的天数。
 *
 * 「打卡」这个心智的核心不是「这个月记了几笔」，而是**有没有断**。
 * 所以给两个数：
 *   · 最长连续 —— 这个月最好的状态，用来回顾
 *   · 当前连续 —— 从最近一天往回数的连击，数到断为止
 *
 * 都只在**当月之内**统计。跨月的连续需要向前多读一个月的数据，
 * 而那个成本换来的信息（「我从上月 28 号开始连着记了 15 天」）
 * 在月初那几天才有意义 —— 不值得为它让每次打开流水页都多读一个月。
 * 界面上写的是「本月最长连续」，说清楚它的边界在哪。
 */
const streaks = computed(() => {
  const days = coverage.value
  let longest = 0
  let run = 0

  for (const day of days) {
    if (day.filled) {
      run += 1
      longest = Math.max(longest, run)
    } else if (!day.isFuture) {
      run = 0
    }
    // 未来的日子既不算连击，也不算断 —— 还没到
  }

  // 当前连击：从最后一个「已经发生」的日子往回数。
  // 今天还没记不算断（一天还没过完），所以从今天或昨天起算。
  let current = 0
  for (let i = days.length - 1; i >= 0; i -= 1) {
    const day = days[i]!
    if (day.isFuture) continue
    if (day.filled) current += 1
    else if (day.isToday) continue
    else break
  }

  return { longest, current, recorded: days.filter((d) => d.filled).length }
})

/**
 * 日历展开状态。
 *
 * 存进 localStorage：这是「我更喜欢哪种看法」的偏好，
 * 而不是某个页面的一次性状态。每次进来都要重新点开一次，
 * 用户就会干脆不用它。
 */
const calendarOpen = ref(readCalendarPreference())

function readCalendarPreference(): boolean {
  try {
    return localStorage.getItem('shibei.ledger.calendar') === '1'
  } catch {
    return false
  }
}

function toggleCalendar(): void {
  calendarOpen.value = !calendarOpen.value
  try {
    localStorage.setItem('shibei.ledger.calendar', calendarOpen.value ? '1' : '0')
  } catch {
    // 存不进去只是下次回到默认状态，不是错误
  }
}

/** 点日历上的某一天 → 滚到那天的小票。这是「定位」这件事本身。 */
function scrollToDay(date: string): void {
  document.getElementById(`day-${date}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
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
          <!--
            记账覆盖：一条紧凑的细墨，点开变成日历。

            两种形态分工明确：
              细条 —— 「这个月的形状」。有没有断、断得早还是断得晚，一眼可见，
                      代价是十几个像素高。
              日历 —— 「具体是哪一天」。缺口在第 7 格还是第 8 格，细条上数不出来；
                      而日历每一格都印着日期，还能点进去。

            细条整个是一条横贯票面的可点区域：高约 22px、宽约 330px，
            远在 24×24 的触摸门槛之上。而日历格子约 42×30，同样够大。
          -->
          <template v-else>
            <div class="pt-4">
              <ReceiptRule variant="perf" />
            </div>

            <!--
              细条本身**不是**控件。

              ★ 它原先整条可点，而可点区域没有任何视觉线索 —— 用户只能靠猜。
                改成下拉按钮之后，「这里能展开」变成了一件看得见的事，
                而细条回到它本来的身份：一张图。

              ★ 今天不再单独加一圈边框。
                那个 ring 是新制的细条上唯一一个异形元素，而细条的整价值
                恰恰在于**齐整的一排**：加了它就变成「一排小条 + 一个不一样的东西」，
                眼睛会先去看那个不一样的东西。今天的标记留给日历 —— 那里每一格
                都有日期，本来就知道今天是几号，标记反而多余。
            -->
            <div class="flex items-end gap-[3px] pt-4" aria-hidden="true">
              <div
                v-for="day in coverage"
                :key="day.date"
                class="h-4 flex-1"
                :class="
                  day.filled ? 'bg-ink' : day.isFuture ? 'bg-rule-soft' : 'border border-rule'
                "
              />
            </div>

            <div class="flex items-center justify-between pt-1.5">
              <span class="machine">1 日</span>

              <button
                type="button"
                class="my-1 flex h-8 w-8 items-center justify-center text-ink-soft"
                :aria-expanded="calendarOpen"
                :aria-label="`当月共 ${streaks.recorded} 天有记账，${calendarOpen ? '收起' : '展开'}日历`"
                @click="toggleCalendar"
              >
                <ChevronDown
                  :size="16"
                  :stroke-width="2"
                  aria-hidden="true"
                  class="transition-transform"
                  :class="calendarOpen ? 'rotate-180' : ''"
                />
              </button>

              <span class="machine">{{ coverage.length }} 日</span>
            </div>

            <!-- 日历：每格约 42×30，可以放心做成可点的 -->
            <div v-if="calendarOpen" class="pt-4">
              <!--
                正方形小格，居中。

                ★ 不用 aspect-[7/5] + w-full。
                  那会让每格跟着票宽长成 48×34 的长方形 —— 一方面「太大了」，
                  另一方面宽度随屏宽变化时，同一张日历在不同手机上疏密不同。
                  固定 2rem（32px）+ gap-1.5，整块 260px 居中：
                  形状稳定，而且在 390px 宽的小票上两侧留白，不显得拥挤。
              -->
              <div class="mx-auto grid w-fit grid-cols-7 gap-1.5">
                <span
                  v-for="label in WEEKDAY_HEAD"
                  :key="label"
                  class="machine w-8 pb-1 text-center"
                  aria-hidden="true"
                >
                  {{ label }}
                </span>

                <template
                  v-for="(cell, index) in calendarCells"
                  :key="cell?.date ?? `pad-${index}`"
                >
                  <span v-if="cell === null" class="h-8 w-8" />
                  <button
                    v-else
                    type="button"
                    class="num h-8 w-8 border text-[0.75rem] transition-colors"
                    :class="
                      cell.filled
                        ? 'border-ink bg-ink text-paper'
                        : cell.isFuture
                          ? 'border-transparent bg-rule-soft/60 text-ink-faint'
                          : 'border-rule text-ink-faint active:bg-paper-sunk'
                    "
                    :disabled="!cell.filled"
                    :aria-label="
                      `${cell.day} 日${cell.filled ? '，有记账，点开查看' : cell.isFuture ? '，还没到' : '，没有记账'}`
                    "
                    @click="scrollToDay(cell.date)"
                  >
                    {{ cell.day }}
                  </button>
                </template>
              </div>

              <div class="pt-3">
                <ReceiptRule variant="solid" />
              </div>

              <div class="space-y-1.5 pt-3 text-[0.875rem]">
                <div class="flex justify-between gap-3">
                  <span class="text-ink-soft">记了几天</span>
                  <span class="num text-ink">{{ streaks.recorded }} / {{ coverage.length }}</span>
                </div>
                <div class="flex justify-between gap-3">
                  <span class="text-ink-soft">当前连着</span>
                  <span class="num text-ink">{{ streaks.current }} 天</span>
                </div>
                <div class="flex justify-between gap-3">
                  <span class="text-ink-soft">本月最长连着</span>
                  <span class="num text-ink">{{ streaks.longest }} 天</span>
                </div>
              </div>

              <p class="machine pt-3 leading-relaxed">
                实心 = 那天有账，点一下跳到那天的票<br />
                连续只在当月内统计，不跨月
              </p>
            </div>
          </template>
      </ReceiptPaper>

      <!-- 一天一张票。票与票之间的间距必须大于两侧齿高之和（2×5px），
           否则相邻两张票的齿会叠在一起。 -->
      <div v-if="current.list.totalCount > 0" class="mt-6 space-y-6">
        <DayReceipt
          v-for="group in current.list.days"
          :key="group.date"
          :id="`day-${group.date}`"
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
