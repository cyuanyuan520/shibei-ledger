<script setup lang="ts">
/**
 * 日期选择。
 *
 * 三个快捷按钮（今天 / 昨天 / 前天）承担绝大多数情况 —— 记账时十次有九次
 * 就是这几天，让用户为此展开一个日历是浪费。
 * 「其它日期」才打开日历。
 *
 * 日历用 shadcn 的 Calendar（reka-ui 的 CalendarRoot）：它会处理中文月份名、
 * 键盘方向键移动、屏幕阅读器的日期语义。自己写一个日历表格的话，
 * 光是「让屏幕阅读器正确念出 2026 年 8 月 14 日 星期五」这一件事就够写很久。
 */
import { CalendarDays } from '@lucide/vue'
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
      <button
        type="button"
        class="flex min-w-0 items-center gap-1.5 text-left text-[0.9375rem] text-ink transition-colors"
      >
        <CalendarDays :size="15" :stroke-width="1.7" class="shrink-0 text-ink-faint" aria-hidden="true" />
        <span class="truncate">{{ label }}</span>
      </button>
    </PopoverTrigger>

    <PopoverContent class="w-auto p-0" align="start" :side-offset="6">
      <div class="flex items-center gap-1 border-b border-rule-soft p-2">
        <button
          v-for="quick in QUICK"
          :key="quick.label"
          type="button"
          class="flex-1 rounded-sm px-3 py-1.5 text-[0.8125rem] text-ink transition-colors hover:bg-paper-sunk active:bg-rule-soft"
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
