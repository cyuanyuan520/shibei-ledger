<script setup lang="ts">
/**
 * 月份翻页。
 *
 * ── 为什么它不再显示月份 ──
 *
 * 原先中间有一个「十月」，而票面上同时也印着这个月份 —— 同一句话说了两遍，
 * 在流水页上更明显：一个 1.75rem 的大「十月」旁边紧挨着一个写着「十月」的切换器。
 *
 * 现在月份**只在票面上出现一次**（那是票据本身的属性），
 * 切换器只负责「换一张」，所以它只剩下箭头和一个「本月」。
 * 控件不重复内容，这是「台面放控件、票面放记录」这条分界的自然结果。
 *
 * 两个箭头合成一个带框的小控件，而不是两个各带边框的按钮：
 * 一对必须连用的按钮画成一个控件，用户一眼就知道它们是一件事。
 */
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { shiftMonthKey, toMonthKey } from '@/lib/date'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

function step(delta: number): void {
  emit('update:modelValue', shiftMonthKey(props.modelValue, delta))
}

/**
 * 回到本月。已经在当月时不显示 ——
 * 一个永远没用的控件比没有这个控件更让人分心。
 */
const isCurrentMonth = computed(() => props.modelValue === toMonthKey(new Date()))
</script>

<template>
  <!--
    ★ 外面这层 `overflow-hidden` 会把焦点环裁掉。

    焦点环是 `outline: 2px solid` 配 `outline-offset: 2px` —— 它画在按钮
    **外面** 2px 处，而这一层把它框在圆角里，于是环的左边/上边/下边全没了，
    只剩右边那一条落在**相邻那个按钮身上**。实测：按钮本体 64×64 设备像素，
    而聚焦后墨迹包围盒是 8×255 —— 一条竖线，没有描出被聚焦的控件。

    而这两个箭头是整个页面最先 Tab 到的两个控件。

    修法是把这两个按钮的环**向内缩**：`outline-offset` 取负值时，
    outline 画在元素**内部**，于是裁不掉，而且仍然完整地包围着按钮。

    写法必须能压过 `@layer base` 里的全局 :focus-visible —— 工具类属于
    utilities 层，层优先级高于选择器特异性，所以这里能赢。
  -->
  <div class="flex items-center gap-2">
    <div class="flex items-center overflow-hidden rounded-md border border-ink/25 bg-paper/70">
      <button
        type="button"
        class="flex size-8 items-center justify-center text-ink transition-colors focus-visible:[outline-offset:-2px] active:bg-paper-sunk"
        aria-label="上一个月"
        @click="step(-1)"
      >
        <ChevronLeft :size="17" :stroke-width="1.9" aria-hidden="true" />
      </button>

      <span class="h-5 w-px bg-ink/15" aria-hidden="true"></span>

      <button
        type="button"
        class="flex size-8 items-center justify-center text-ink transition-colors focus-visible:[outline-offset:-2px] active:bg-paper-sunk"
        aria-label="下一个月"
        @click="step(1)"
      >
        <ChevronRight :size="17" :stroke-width="1.9" aria-hidden="true" />
      </button>
    </div>

    <button
      v-if="!isCurrentMonth"
      type="button"
      class="px-0.5 text-[0.75rem] text-ink underline decoration-dotted underline-offset-2"
      @click="emit('update:modelValue', toMonthKey(new Date()))"
    >
      本月
    </button>
  </div>
</template>
