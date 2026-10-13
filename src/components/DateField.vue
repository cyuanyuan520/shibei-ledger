<script setup lang="ts">
/** 日期选择器，提供近期快捷日期与单日历选择。 */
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
  // 日历仅接受单日，忽略范围与空值。
  if (value === undefined || value === null || Array.isArray(value)) return
  const key = calendarToDateKey(value as Parameters<typeof calendarToDateKey>[0])
  if (key !== '') choose(key)
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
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
