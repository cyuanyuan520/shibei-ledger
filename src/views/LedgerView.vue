<script setup lang="ts">
/**
 * 流水 —— 一天一张小票，从上往下贴。
 *
 * ── 为什么控件在「台面」上而不在票上 ──
 *
 * 月份切换、合计、截断提示都放在票外的灰色台面上。理由不是排版偏好：
 * 小票上不该有按钮。票是**记录**，它记下的是已经发生的事；
 * 能改变显示范围的控件属于机器那一侧。把两者分开，
 * 每一张小票才读得成一张完整的、不可交互的纸。
 *
 * ── 顶部合计必须来自全月 ──
 *
 * 列表有上限，某个月记满 600 笔时用户只会看到 500 笔。如果合计也只是
 * 那 500 笔的合计，台面上的数字和概览页的数字就会对不上，而两边都不解释为什么。
 * 所以这里同时取两个来源：列表（窗口）与 /api/summary（全月）。
 *
 * 两个独立请求会带来更隐蔽的问题：屏幕上一度可以是
 * 「四月的抬头 + 四月的合计 + 三月的流水」。所以月份与它的两个载荷
 * 被绑成一个不可分离的单元 —— 任何一方没跟上就显示骨架，
 * 而不是一个自信的错数字。
 */
import { computed, ref, watch } from 'vue'
import DayReceipt from '@/components/DayReceipt.vue'
import MonthSwitcher from '@/components/MonthSwitcher.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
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

const totals = computed(() => current.value?.summary.totals ?? null)
const loadingCurrent = computed(() => current.value === null && page.error.value === null)
const atLimit = computed(() => current.value !== null && current.value.list.limit >= MAX_LIMIT)

const year = computed(() => Number(month.value.slice(0, 4)))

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
    <!-- ── 台面：抬头与控件 ───────────────────────────────────────────── -->
    <header class="mb-3 px-2">
      <div class="flex items-baseline justify-between gap-4">
        <h1
          class="font-mono text-[1.75rem] leading-none font-medium tracking-[0.06em] text-ink"
        >
          {{ monthKeyLabel(month) }}
        </h1>
        <div class="flex items-center gap-3">
          <span class="num text-[0.8125rem] leading-none text-ink-faint">{{ year }}</span>
          <MonthSwitcher v-model="month" />
        </div>
      </div>

      <!-- 全月合计。三列等宽对齐，于是三个数能竖着对上各自的名字。 -->
      <dl class="mt-3.5 grid grid-cols-3 gap-2 border-t border-ink/25 pt-2.5">
        <div>
          <dt class="machine">支出</dt>
          <dd class="num mt-1 text-[0.875rem] leading-none text-ink">
            {{ totals ? '\u2212' + formatYuan(totals.expenseCents) : '—' }}
          </dd>
        </div>
        <div>
          <dt class="machine">收入</dt>
          <dd class="num mt-1 text-[0.875rem] leading-none text-ink">
            {{ totals ? '+' + formatYuan(totals.incomeCents) : '—' }}
          </dd>
        </div>
        <div class="text-right">
          <dt class="machine">结余</dt>
          <dd class="num mt-1 text-[0.875rem] leading-none font-medium text-ink">
            {{ totals ? formatYuan(totals.balanceCents) : '—' }}
          </dd>
        </div>
      </dl>
    </header>

    <!-- ── 骨架：与真实票面同形，加载完成后不会整页跳动 ──────────────── -->
    <div v-if="loadingCurrent" class="space-y-3" aria-busy="true">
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
    </div>

    <div v-else-if="page.error.value" class="px-2 py-6">
      <p class="text-[0.875rem] leading-relaxed text-ink">{{ page.error.value }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="reload">重新载入</Button>
    </div>

    <!-- ── 空票：这个月一张都没有 ────────────────────────────────────── -->
    <ReceiptPaper v-else-if="current && current.list.totalCount === 0">
      <p class="py-8 text-center text-[0.875rem] leading-relaxed text-ink-soft">
        这个月还没有记过一笔
      </p>
      <p class="pb-2 text-center text-[0.6875rem] leading-relaxed text-ink-faint">
        点下方中间的「记一笔」，第一笔就会出现在这里
      </p>
    </ReceiptPaper>

    <template v-else-if="current">
      <!-- 截断说明放在票之前：用户应该在看数字之前就知道它不完整。
           这里能说「上面的合计是全月合计」是因为它确实来自 /api/summary。 -->
      <div v-if="current.list.hasMore" class="mb-3 px-2">
        <p class="machine leading-relaxed">
          本月共 {{ current.list.totalCount }} 笔，当前显示最近
          {{ current.list.limit }} 笔。上方合计为全月合计，不受此限制。
        </p>
      </div>

      <div class="space-y-6">
        <DayReceipt
          v-for="group in current.list.days"
          :key="group.date"
          :group="group"
          @pick="openTxnSheetForEdit"
        />
      </div>

      <div v-if="current.list.hasMore" class="mt-3 px-2">
        <Button v-if="!atLimit" variant="outline" class="w-full" @click="showMore">
          显示更多（当前上限 {{ current.list.limit }} 笔）
        </Button>
        <p v-else class="machine leading-relaxed">
          单月最多显示 {{ MAX_LIMIT }} 笔。要看更早的记录请切换到上一个月；
          上方的合计始终是全月合计。
        </p>
      </div>
    </template>
  </div>
</template>
