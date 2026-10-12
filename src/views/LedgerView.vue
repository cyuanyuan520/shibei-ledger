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
import { monthPeriodLabel, monthShortName, toDateKey, toMonthKey } from '@/lib/date'
import { computeStreaks, type StreakDay } from '@/lib/streak'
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
interface CoverageDay extends StreakDay {
  day: number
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
// 连续天数的算法在 src/lib/streak.ts —— 抽出去是为了能被测试钉住。
const streaks = computed(() => computeStreaks(coverage.value))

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
      <!-- ══ 台面：这一叠是什么 ════════════════════════════════════════
           ★ 它**不是一张小票**。

           用户的原话是「顶部摘要和下面的普通小票太像同级卡片，导致页面缺乏层次感」——
           而那个问题的根源是：两者都是白纸、同宽、同样的内边距、同样的投影，
           所以眼睛读到的是「两张一样的卡片」。

           修法不是把头部做得更重（那是把两个同级卡片变成一大一小两张卡片），
           而是**把它从「纸」里拿出来**：小票是记录，而这一段是页面外壳 ——
           它告诉你这叠纸是什么。放在台面上，于是台面 = 外壳、纸 = 内容，
           这套设计本来就有的二分在这里正好用得上。

           顺带解决了「背景太重」：把内容从纸上挪到台面上，
           纸的块数少了一张，页面反而更轻。 -->
      <section class="mb-6 px-2">
        <div class="flex items-baseline justify-between gap-3">
          <p class="num text-[1.0625rem] leading-none font-medium text-ink">{{ periodLabel }}</p>
          <p v-if="rollMeta" class="machine leading-none">{{ rollMeta }}</p>
        </div>

        <template v-if="current.list.totalCount === 0">
          <p class="pt-4 text-[0.875rem] leading-relaxed text-ink-soft">
            这个月还没有记过一笔
          </p>
          <p class="pt-1.5 text-[0.75rem] leading-relaxed text-ink-faint">
            点下方中间的「记一笔」，第一笔就会出现在这里
          </p>
        </template>

        <template v-else>
          <!--
            记账覆盖条：当月每一天一道细墨，有记录的是实心。

            ★ 它本身**不是**控件。原先整条可点，而可点区域没有任何视觉线索 ——
              用户只能靠猜。箭头才是控件。

            ★ 今天不单独加圈。那个 ring 是齐整的一排里唯一的异形元素，
              而细条的全部价值就在于齐整：加了它，眼睛会先去看那个不一样的东西。
              今天是几号在日历里本来就看得见。
          -->
          <div class="flex items-end gap-[3px] pt-3.5" aria-hidden="true">
            <div
              v-for="day in coverage"
              :key="day.date"
              class="h-4 flex-1"
              :class="day.filled ? 'bg-ink' : day.isFuture ? 'bg-ink/8' : 'bg-ink/20'"
            />
          </div>

          <div class="flex items-center justify-between pt-0.5">
            <span class="machine">1 日</span>

              <!-- 收起状态下箭头在这行里。展开后它跟着纸走到下面 ——
                   控件的动作方向必须和内容展开的方向一致，
                   否则点了之后消失的东西在箭头的另一侧。
                   它多出来的高度用负边距吃掉了，见下面那张纸的末尾。 -->
              <button
                v-if="!calendarOpen"
                type="button"
                class="my-0.5 flex h-8 w-8 items-center justify-center text-ink-soft"
                :aria-expanded="calendarOpen"
                :aria-label="`当月共 ${streaks.recorded} 天有记账，展开日历`"
                @click="toggleCalendar"
              >
                <ChevronDown :size="16" :stroke-width="2" aria-hidden="true" />
              </button>
            <span class="machine">{{ coverage.length }} 日</span>
          </div>

        </template>
      </section>

      <!--
        记账索引：展开后是一张**独立的小票**。

        ★ 它上一版挂在台面的 `<section>` 里，和记账覆盖条挤在一起，
          于是读起来是「一段说明文字 + 一堆控件」——
          而它其实是一份**索引**：一张能单独拿在手里的纸。

          搬到纸上之后，每一处细节都回到票的语言：
          · 顶部一条实线，是票头与票身的断口（和日票同一个规矩）
          · 左边是迷你月历，18×18 的格子、4px 间距 —— 高密度、低权重
          · 右边三行「票据字段」：标签在左、数值在右、中间一条点线牵过去
            （点线是发票与菜单的写法，它让两端成为一个字段而不是两个词）
          · 数值 17px 而标签 12px —— 「突出数字」靠的是字号差，不是加粗

        ★ 格子仍可点，而这一点确实违反了「纸不可交互」。
          接受它是因为这个组件**本身就是索引** ——
          索引的天职就是导航，一个不能点开的索引不是索引。
          其余仍然守着那条线：控件（收起箭头）留在台面上，不进纸。
      -->
      <ReceiptPaper v-if="calendarOpen" class="mt-6">
        <div class="flex items-baseline justify-between gap-3">
          <!--
            ★ 12px，不是 18px。

            日票的标题也是 18px，但它主要是**数字**（Plex Mono），
            而这里是四个汉字 —— 同样 px 下汉字几乎撑满字面，数字不到一半，
            所以两者虽然数值相同，读起来却不是一个量级。

            点阵字体只有设计尺寸的**整数倍**可用：6× 放大下量过，
            12px 每一笔都是同一格宽、绝对均匀，而 15px 的笔画粗细不齐
            （2.5 格摊到像素上）。所以比 18 小的只有一个选择。

            同是 12px 时靠字距把它和字段标签分开 ——
            字距是唯一不会和点阵打架的属性（它只加空隙，不碰笔画）。
          -->
          <p class="num text-[0.75rem] leading-none font-medium tracking-[0.15em] text-ink">
            记账索引
          </p>
          <p class="machine leading-none text-ink-faint">{{ monthShortName(month) }}</p>
        </div>

        <div class="pt-3">
          <ReceiptRule variant="solid" />
        </div>

        <!--
          ★ 日历与统计是一块，不是左右两块。

          上一版用「标签 —点线— 数值」，而点线的天职就是把两端撑开 ——
          于是数值被顶到最右，中间留下一段什么都没说的空白，
          整个展开区读起来就成了「左边一个日历、右边一张表」两个模块。

          改成真正意义上的两列表格：标签一列、数值一列，两列都按内容宽度。
          于是整块自然收紧，紧贴在日历右边，间距只剩 gap-3 的 12px。
          右边的留白留着 —— 它比撑开的空白安静。

          三行 items-center 对齐日历整体，而不是从星期行开始往下数：
          后者会让统计看起来是日历的附注。
        -->
        <div class="flex items-center justify-center gap-10 pt-3.5">
          <!--
            迷你月历。

            18×18 的格子配 **6px** 的间距 —— 比上一版（20×20 配 3px）更小更密，
            而间距反而更大：格与格之间的空隙才是「一排格子」这个形态的来源，
            贴在一起就成了色块。整块 162px。

            ★ 6px 不是随手取的：**18 + 6 = 24**，而 24 是 WCAG 2.5.8（AA）
              对触摸目标的要求。格子本身比 24 小，但规则里有一条
              「间距」例外 —— 只要相邻目标的**中心距**不小于 24px 就通过。
              上一版是 4px 间距、中心距 22px，两条都不满足。

              也就是说那个 6px 是**规则算出来的**，不是目测顺手。
              而格子太小、真的加到 24×24 的话，整块会从 162px 涨到 192px，
              把用户想要的紧凑感吃掉。

            今天的标记用 **outline**：它是纯方形的、不参与布局，
            而且无论格子是实心还是空心都看得见 ——
            因为它与格子之间隔着一圈纸色（offset）。
            写了 var(--ink) 而不是 Tailwind 的简写，是因为
            outline 在没写 style 时不显形，那种失败是静默的。
          -->
          <div class="grid shrink-0 grid-cols-7 gap-1.5">
            <!--
              ★ 星期表头原先写的是 9px（text-[0.5625rem]）。

              那不是「偏钝」而是**明确违规**：点阵字体的设计尺寸是 12px，
              小于它的字号根本不是锐不锐的问题，而是字根本没画完。
              而这条规矩是我自己写进 main.css 的 ——
              **规矩在新写的代码里执行、在旧代码里不执行**，这正是它最坏的形态。

              12px 放在 18px 宽的列里刚好（汉字字面约等于字号）。
            -->
            <span
              v-for="label in WEEKDAY_HEAD"
              :key="label"
              class="machine w-[1.125rem] pb-1 text-center text-[0.75rem] leading-none"
              aria-hidden="true"
            >
              {{ label }}
            </span>

            <template
              v-for="(cell, index) in calendarCells"
              :key="cell?.date ?? `pad-${index}`"
            >
              <span v-if="cell === null" class="h-[1.125rem] w-[1.125rem]" />
              <button
                v-else
                type="button"
                class="num h-[1.125rem] w-[1.125rem] border text-[0.625rem] leading-none transition-colors"
                :class="[
                  cell.filled
                    ? 'border-ink bg-ink text-paper'
                    : cell.isFuture
                      ? 'border-transparent bg-ink/6 text-ink-faint'
                      : 'border-rule text-ink-soft active:bg-ink/10',
                  cell.isToday ? '[outline:2px_solid_var(--ink)] [outline-offset:1px]' : '',
                ]"
                :disabled="!cell.filled"
                :aria-label="
                  `${cell.day} 日${cell.isToday ? '，今天' : ''}${cell.filled ? '，有记账，点开查看' : cell.isFuture ? '，还没到' : '，没有记账'}`
                "
                @click="scrollToDay(cell.date)"
              >
                {{ cell.day }}
              </button>
            </template>
          </div>

          <dl class="grid shrink-0 grid-cols-[auto_auto] items-baseline gap-x-4 gap-y-3">
            <dt class="text-[0.75rem] leading-none text-ink-soft">已记天数</dt>
            <dd class="num text-[1.0625rem] leading-none font-medium text-ink">
              {{ streaks.recorded
              }}<span class="ml-0.5 text-[0.75rem] font-normal text-ink-soft">天</span>
            </dd>

            <dt class="text-[0.75rem] leading-none text-ink-soft">当前连续</dt>
            <dd class="num text-[1.0625rem] leading-none font-medium text-ink">
              {{ streaks.current
              }}<span class="ml-0.5 text-[0.75rem] font-normal text-ink-soft">天</span>
            </dd>

            <dt class="text-[0.75rem] leading-none text-ink-soft">最长连续</dt>
            <dd class="num text-[1.0625rem] leading-none font-medium text-ink">
              {{ streaks.longest
              }}<span class="ml-0.5 text-[0.75rem] font-normal text-ink-soft">天</span>
            </dd>
          </dl>
        </div>
      </ReceiptPaper>

      <!--
        收起箭头留在台面上、不进纸：纸是记录，控件是机器。

        ★ 它展开后落到索引纸的下面 —— 控件的动作方向必须和内容展开的方向
          一致，否则点了之后消失的东西在箭头的另一侧。

        ★ 但它**不能再多占高度**。上一版这里是 mt-5 + 32px + mt-6 = 76px，
          于是我把箭头搬到上面去省空间 —— 省对了数字，改坏了方向。

          现在：箭头块的上下边距各 4px，而下面那叠日票在展开时不再重复
          加一次 mt-6。总间距 = 4 + 32 + 4 = **40px**，
          和索引内部那道 40px 的节奏同一个数。
      -->
      <div v-if="calendarOpen" class="my-1 flex justify-center">
        <button
          type="button"
          class="flex h-8 w-8 items-center justify-center text-ink-soft"
          aria-expanded="true"
          aria-label="收起日历"
          @click="toggleCalendar"
        >
          <ChevronDown :size="16" :stroke-width="2" class="rotate-180" aria-hidden="true" />
        </button>
      </div>

      <!-- 一天一张票。票与票之间的间距必须大于两侧齿高之和（2×5px），
           否则相邻两张票的齿会叠在一起。

           展开索引时上边距归零：间距由上面那个箭头块提供，
           两处都加就是两段空白相加。 -->
      <div
        v-if="current.list.totalCount > 0"
        class="space-y-6"
        :class="calendarOpen ? 'mt-0' : 'mt-6'"
      >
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
