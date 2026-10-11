<script setup lang="ts">
/**
 * 日期选择。
 *
 * ── 这里曾经有一个日历图标，它造成了一个真实的版面错误 ──
 *
 * 触发按钮是 `flex items-center`，第一个子项是那个 SVG。
 * 而一个 flex 容器的基线取自**第一个参与基线对齐的子项** ——
 * 对 SVG 来说那是它的底边。于是当这个按钮被放进一个 `items-baseline`
 * 的父行里（「账户 现金 | 日期 今天」那一行），它整体被顶偏了，
 * 「日期」两个字和左边的「账户」不在同一条水平线上。
 *
 * 修法不是在 CSS 里给图标打补丁，而是**把图标去掉**：
 * 小票上没有图标。那是收据打印机做不到的事，不是一种风格选择。
 * 去掉之后这一行是两段纯文本，基线天然对齐，
 * 而版面少了一个需要单独伺候的元素。
 *
 * 三个快捷按钮（今天/昨天/前天）承担绝大多数情况：记账时十次有九次
 * 就是这几天，为它展开一个日历是浪费。日历留给「其它日期」。
 */
import { computed, ref } from 'vue'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  calendarToDateKey,
  friendlyDateKey,
  parseDateKey,
  shiftDateKey,
  todayCalendarDate,
} from '@/lib/date'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

const open = ref(false)

const selected = computed(() => parseDateKey(props.modelValue))
const label = computed(() => friendlyDateKey(props.modelValue))

const todayKey = todayCalendarDate().toString()

const QUICK = [
  { label: '今天', offset: 0 },
  { label: '昨天', offset: -1 },
  { label: '前天', offset: -2 },
] as const

function choose(key: string): void {
  emit('update:modelValue', key)
  open.value = false
}

function onCalendarUpdate(value: unknown): void {
  // reka-ui 的 v-model 类型是 DateValue | DateRange | undefined，
  // 这里只接受单日。给数组或空值时安静忽略，不去猜用户想要什么。
  if (value === undefined || value === null || Array.isArray(value)) return
  const key = calendarToDateKey(value as Parameters<typeof calendarToDateKey>[0])
  if (key !== '') choose(key)
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <!-- 纯文本触发器：没有任何需要在基线里单独伺候的子元素 -->
      <button type="button" class="min-w-0 text-left text-[0.9375rem] text-ink">
        <span class="block truncate">{{ label }}</span>
      </button>
    </PopoverTrigger>

    <PopoverContent class="w-auto p-0" align="start" :side-offset="6">
      <div class="flex items-center border-b border-rule-soft">
        <button
          v-for="(quick, index) in QUICK"
          :key="quick.label"
          type="button"
          class="num flex-1 px-3 py-2 text-[0.8125rem] text-ink transition-colors hover:bg-paper-sunk active:bg-rule-soft"
          :class="index < QUICK.length - 1 ? 'border-r border-rule-soft' : ''"
          @click="choose(shiftDateKey(todayKey, quick.offset))"
        >
          {{ quick.label }}
        </button>
      </div>

      <Calendar
        :model-value="selected"
        locale="zh-CN"
        :max-value="todayCalendarDate()"
        class="p-2"
        @update:model-value="onCalendarUpdate"
      />
    </PopoverContent>
  </Popover>
</template>
