<script setup lang="ts">
/**
 * 分类选择器。
 *
 * 96 个分类（16 个一级 / 80 个子目）不能用一个滚动长列表解决 ——
 * 记账时人脑里想的是「餐饮 → 午餐」，所以界面必须照着这个顺序组织。
 *
 * 用 shadcn 的 Command 而不是自己写过滤列表，换来的东西是实打实的：
 * 输入即过滤、上下键遍历、回车选中、列表项高亮、屏幕阅读器的
 * combobox + listbox 语义，全部由 reka-ui 提供。自己实现这些，
 * 尤其是最后一条，很难做对。
 *
 * ⚠ 一个容易搞错的机制：**过滤匹配的是渲染出来的文字，不是 value**。
 * reka-ui 读 item 的 `textContent`，而 `value` 只在 textContent 为空时才兼底 ——
 * 那个分支走不到。所以「输入『餐饮』也能搜到下属的『午餐』」这件事
 * 必须靠在条目里写出父名来实现（用 sr-only，顺便也让读屏用户听到完整路径）。
 */
import { computed, ref, watch } from 'vue'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { resolveIcon } from '@/lib/icons'
import { useLedgerStore } from '@/stores/ledger'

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

const nodes = computed(() => (props.kind === 'expense' ? ledger.tree.expense : ledger.tree.income))

/** Command 的选中值。选中后立刻关掉面板，所以它只需要能反映「当前值」。 */
const model = ref('')

watch(
  () => props.open,
  (open) => {
    if (open) model.value = ''
  },
)

function pick(categoryId: string): void {
  emit('select', categoryId)
  emit('update:open', false)
}
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent side="bottom" class="flex h-[76dvh] flex-col gap-0 p-0">
      <SheetHeader class="px-5 pt-5 pb-3 text-left">
        <SheetTitle class="font-serif text-[1.0625rem] font-semibold text-ink">
          选择分类
        </SheetTitle>
        <!-- 视觉上不需要这句，但对话框必须有一个描述，否则屏幕阅读器
             只会念出一个没有上下文的标题。 -->
        <SheetDescription class="sr-only">
          搜索或从列表中选择一个{{ kind === 'expense' ? '支出' : '收入' }}分类
        </SheetDescription>
      </SheetHeader>

      <Command v-model="model" class="flex min-h-0 flex-1 flex-col rounded-none bg-transparent">
        <!-- 搜索框底部本来就是一条单横线，与账簿的分隔语言一致 -->
        <CommandInput placeholder="搜索分类，如「午餐」" />

        <CommandList class="max-h-none min-h-0 flex-1 px-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <CommandEmpty class="py-10 text-center text-[0.8125rem] text-ink-faint">
            没有匹配的分类。
          </CommandEmpty>

          <CommandGroup
            v-for="node in nodes"
            :key="node.id"
            :heading="node.name"
            class="pb-1"
          >
            <!--
              「不分细项」不是凑数的选项：很多支出确实记不清是早餐还是午餐，
              强行要求选到子目只会让人随手挑一个，账目反而更不准。
              它排在最前面，因为「归到一级」是最省事的那条路。
            -->
            <CommandItem
              :value="`${node.name} ${node.name} 不分细项`"
              class="gap-2.5 py-2.5"
              @select="pick(node.id)"
            >
              <component
                :is="resolveIcon(node.icon)"
                :size="17"
                :stroke-width="1.6"
                class="text-ink-faint"
                aria-hidden="true"
              />
              <span class="text-ink-soft">整个「{{ node.name }}」</span>
            </CommandItem>

            <!--
              每条子目的 value 拼了父名，但真正被过滤匹配的不是 value ——
              见下方的 sr-only 说明。
            -->
            <CommandItem
              v-for="child in node.children"
              :key="child.id"
              :value="`${node.name} ${child.name}`"
              class="gap-2.5 py-2.5 pl-9 text-ink"
              :class="child.id === selectedId ? 'font-medium' : ''"
              @select="pick(child.id)"
            >
              <!--
                父名放在 sr-only 里，不是装饰。
                CommandItem 的过滤匹配的是**渲染出来的文字**（reka-ui 读 textContent，
                而 `value` 只作为 textContent 为空时的兼底，那个兼底走不到），
                所以不把「餐饮」写进子目的文本里，输入「餐饮」就搜不到「午餐」——
                而那是最自然的一种搜法。

                同时它也是给屏幕阅读器听的：单念一个「午餐」没有上下文，
                「餐饮 午餐」才是用户在选的东西。
              -->
              <span class="sr-only">{{ node.name }}</span>
              {{ child.name }}
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </SheetContent>
  </Sheet>
</template>
