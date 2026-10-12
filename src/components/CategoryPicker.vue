<script setup lang="ts">
/**
 * 分类选择器。分两级：先在一屏里看全所有一级，再进它的子目。
 *
 * 96 个分类不能塞进一个滚动列表。记账时脑子里想的是「餐饮 → 午餐」，
 * 这个顺序用两级网格只要两下，既不滚动也不用打字。
 *
 * 一级都是两个字，四列排下来一行四个、最多四行，一屏装得下。
 * 子目的名字长一些（「公交地铁」四字），所以那一步用三列。
 *
 * 子目没有自己的图标，只用文字。用父级图标会让同一个父下的所有子目
 * 长得一模一样，反而更难找。
 */
import { computed, ref, watch } from 'vue'
import { ChevronLeft } from '@lucide/vue'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { resolveIcon } from '@/lib/icons'
import { useLedgerStore } from '@/stores/ledger'
import type { CategoryNodeDto } from '@shared/contracts'

const props = defineProps<{
  open: boolean
  kind: 'expense' | 'income'
  selectedId?: string | null
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'select', categoryId: string): void
}>()

const ledger = useLedgerStore()

const nodes = computed(() =>
  props.kind === 'expense' ? ledger.tree.expense : ledger.tree.income,
)

const picked = ref<CategoryNodeDto | null>(null)

// 每次打开都从一级开始，否则会停在上次翻到的那个分类里
watch(
  () => props.open,
  (open) => {
    if (open) picked.value = null
  },
)

function pick(categoryId: string): void {
  emit('select', categoryId)
  emit('update:open', false)
}

const cellClass =
  'flex flex-col items-center justify-center gap-1.5 rounded-[6px] border border-rule/70 ' +
  'px-1 py-2 text-center text-ink transition-colors active:bg-paper-sunk ' +
  'focus-visible:[outline-offset:-2px]'
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent side="bottom" class="flex max-h-[76dvh] flex-col gap-0 p-0">
      <SheetHeader class="flex-row items-center gap-1 px-4 pt-5 pb-3 text-left">
        <button
          v-if="picked"
          type="button"
          class="-ml-1 flex size-8 shrink-0 items-center justify-center rounded-[6px] text-ink transition-colors active:bg-paper-sunk focus-visible:[outline-offset:-2px]"
          aria-label="回到所有分类"
          @click="picked = null"
        >
          <ChevronLeft :size="18" :stroke-width="1.9" aria-hidden="true" />
        </button>

        <SheetTitle class="min-w-0 flex-1 truncate font-mono text-[1.0625rem] font-semibold text-ink">
          {{ picked ? picked.name : '选择分类' }}
        </SheetTitle>

        <!-- 视觉上不需要这句，但对话框必须有描述，否则读屏只会念出一个没有上下文的标题 -->
        <SheetDescription class="sr-only">
          选择一个{{ kind === 'expense' ? '支出' : '收入' }}分类
        </SheetDescription>
      </SheetHeader>

      <!-- 一级：一屏看全 -->
      <div
        v-if="!picked"
        data-testid="category-roots"
        class="grid grid-cols-4 gap-2 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <button
          v-for="node in nodes"
          :key="node.id"
          type="button"
          :class="[cellClass, node.id === selectedId ? 'border-ink bg-paper-sunk' : '']"
          @click="picked = node"
        >
          <component :is="resolveIcon(node.icon)" :size="20" :stroke-width="1.6" aria-hidden="true" />
          <span class="text-[0.75rem] leading-none">{{ node.name }}</span>
        </button>
      </div>

      <!-- 子目：先把「就记在一级上」放在最前 -->
      <div v-else class="overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          :class="[
            cellClass,
            'w-full flex-row justify-start gap-2.5 px-3 py-2.5',
            picked.id === selectedId ? 'border-ink bg-paper-sunk' : '',
          ]"
          @click="pick(picked.id)"
        >
          <component :is="resolveIcon(picked.icon)" :size="17" :stroke-width="1.6" aria-hidden="true" />
          <span class="text-[0.8125rem] text-ink-soft">整个「{{ picked.name }}」</span>
        </button>

        <div data-testid="category-children" class="mt-2 grid grid-cols-3 gap-2">
          <button
            v-for="child in picked.children"
            :key="child.id"
            type="button"
            :class="[
              cellClass,
              'min-h-[52px]',
              child.id === selectedId ? 'border-ink bg-paper-sunk font-medium' : '',
            ]"
            @click="pick(child.id)"
          >
            <span class="text-[0.75rem] leading-tight">{{ child.name }}</span>
          </button>
        </div>
      </div>
    </SheetContent>
  </Sheet>
</template>
