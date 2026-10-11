<script setup lang="ts">
/**
 * 分类的新建 / 编辑面板。
 *
 * 两个约束值得说明：
 *
 * 1. **只允许两级。** 三级分类在统计上会立刻变复杂（按一级聚合时要递归），
 *    而记账这个场景里两级足够表达「餐饮 › 午餐」这种粒度。
 *    服务端也拒绝三级，这里只是提前把入口收掉。
 *
 * 2. **图标只属于一级。** 二级分类在流水行里是顶着父级图标出现的
 *    （「午餐」显示餐具图标），给每个子目各配一个图标既没有位置显示，
 *    也会让 96 个分类变成 96 个需要单独维护的图标。
 */
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { ApiError } from '@/lib/api'
import { ICON_LABELS, ICON_NAMES, resolveIcon } from '@/lib/icons'
import { queries } from '@/lib/queries'
import { useLedgerStore } from '@/stores/ledger'
import type { CategoryDto, CategoryNodeDto } from '@shared/contracts'

const props = defineProps<{
  open: boolean
  /** 编辑已有分类时传入 */
  category: CategoryDto | null
  /** 新建时：归属的一级分类。null 表示新建一个一级分类。 */
  parent: CategoryNodeDto | null
  kind: 'expense' | 'income'
}>()

const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>()

const ledger = useLedgerStore()

const name = ref('')
const icon = ref('CircleEllipsis')
const saving = ref(false)

const isEdit = computed(() => props.category !== null)
const isTopLevel = computed(() => (isEdit.value ? props.category?.parentId === null : props.parent === null))

watch(
  () => props.open,
  (open) => {
    if (!open) return
    const category = props.category
    if (category) {
      name.value = category.name
      icon.value = category.icon ?? 'CircleEllipsis'
    } else {
      name.value = ''
      icon.value = 'CircleEllipsis'
    }
  },
)

const trimmedName = computed(() => name.value.trim())

/** 同级重名在数据库里会被拒（那是正确的一道防线），这里提前说清楚。 */
const siblings = computed(() => {
  if (isEdit.value) {
    const parentId = props.category?.parentId ?? null
    if (parentId === null) {
      const list = props.kind === 'expense' ? ledger.tree.expense : ledger.tree.income
      return list.map((n) => n.name)
    }
    const list = props.kind === 'expense' ? ledger.tree.expense : ledger.tree.income
    return list.find((n) => n.id === parentId)?.children.map((c) => c.name) ?? []
  }
  if (props.parent === null) {
    const list = props.kind === 'expense' ? ledger.tree.expense : ledger.tree.income
    return list.map((n) => n.name)
  }
  return props.parent.children.map((c) => c.name)
})

const duplicate = computed(
  () => trimmedName.value.length > 0 && siblings.value.includes(trimmedName.value),
)

const canSave = computed(
  () => trimmedName.value.length > 0 && !duplicate.value && !saving.value,
)

async function save(): Promise<void> {
  if (!canSave.value) return
  saving.value = true

  try {
    if (props.category) {
      await queries.updateCategory(props.category.id, isTopLevel.value ? { name: trimmedName.value, icon: icon.value } : { name: trimmedName.value })
      toast.success('已保存')
    } else {
      await queries.createCategory({
        name: trimmedName.value,
        kind: props.kind,
        parentId: props.parent?.id ?? null,
        icon: isTopLevel.value ? icon.value : null,
      })
      toast.success('已添加')
    }
    // 这里刻意重新拉一次全量，而不是用刚才返回的 DTO 就地打补丁。
    //
    // 写入接口确实返回了完整资源（见 api/_lib/queries.ts 的说明），但分类树是
    // **服务端推导出来的**形状（一级 + 子目 + 每级排序）。在客户端重建它等于把
    // 那套推导逻辑再实现一遍，而两份实现一定会分叉。账户的净资产合计同理。
    //
    // 代价是两次额外往返，而收益是本地状态一定与服务器一致。
    // 这个取舍在首版是对的：自部署的单人账簿里，改一次账户不是高频操作，
    // 而「本地显示的名字和服务器里的不一样」是很难排查的一类问题。
    await ledger.refresh()
    ledger.touch()
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '保存失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}

async function toggleArchived(): Promise<void> {
  if (!props.category) return
  try {
    await queries.updateCategory(props.category.id, { archived: !props.category.archived })
    await ledger.refresh()
    ledger.touch()
    toast.success(
      props.category.archived
        ? '已恢复'
        : props.category.parentId === null
          ? '已归档（子目一并归档）'
          : '已归档',
    )
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '操作失败，请稍后重试。')
  }
}

async function remove(): Promise<void> {
  if (!props.category) return
  saving.value = true
  try {
    await queries.deleteCategory(props.category.id)
    await ledger.refresh()
    ledger.touch()
    toast.success('已删除')
    emit('update:open', false)
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '删除失败，请稍后重试。')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="emit('update:open', $event)">
    <SheetContent side="bottom" class="gap-0 p-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <SheetHeader class="page-x pt-5 pb-3 text-left">
        <SheetTitle class="font-serif text-[1.0625rem] font-semibold text-ink">
          <template v-if="isEdit">编辑分类</template>
          <template v-else-if="parent">在「{{ parent.name }}」下添加子目</template>
          <template v-else>添加一级分类</template>
        </SheetTitle>
        <SheetDescription class="sr-only">
          填写分类名称{{ isTopLevel ? '并选择一个图标' : '' }}
        </SheetDescription>
      </SheetHeader>

      <div class="rule-t"></div>

      <div class="max-h-[64dvh] overflow-y-auto">
        <div class="page-x">
          <label class="block pt-4 pb-1.5 text-[0.8125rem] text-ink-soft" for="category-name">名称</label>
          <Input
            id="category-name"
            v-model="name"
            maxlength="20"
            :placeholder="parent ? '如：下午茶' : '如：宠物'"
            class="h-11 rounded-sm border-rule-soft bg-transparent text-[0.9375rem] focus-visible:border-ink focus-visible:ring-0"
          />
          <p v-if="duplicate" class="pt-1.5 text-[0.75rem] text-danger">
            同一级里已经有叫「{{ trimmedName }}」的分类了。
          </p>
        </div>

        <div v-if="isTopLevel" class="page-x mt-5">
          <p class="pb-2 text-[0.8125rem] text-ink-soft">图标</p>
          <!-- 可访问名用中文（ICON_LABELS），不能用 lucide 的英文标识；
               选中态用 aria-checked 而不是只靠边框颜色。 -->
          <div class="grid grid-cols-8 gap-1" role="radiogroup" aria-label="图标">
            <button
              v-for="item in ICON_NAMES"
              :key="item"
              type="button"
              role="radio"
              :aria-checked="icon === item"
              :aria-label="ICON_LABELS[item]"
              class="flex aspect-square items-center justify-center rounded-sm border transition-colors"
              :class="
                icon === item ? 'border-ink bg-paper-sunk text-ink' : 'border-transparent text-ink-faint'
              "
              @click="icon = item"
            >
              <component :is="resolveIcon(item)" :size="17" :stroke-width="1.6" aria-hidden="true" />
            </button>
          </div>
        </div>

        <p v-else class="page-x pt-4 text-[0.75rem] leading-relaxed text-ink-faint">
          子目沿用一级分类的图标，在流水里也是顶着它出现，所以不需要单独选。
        </p>

        <div v-if="isEdit" class="page-x mt-6 space-y-2">
          <Button variant="outline" class="w-full" @click="toggleArchived">
            {{ category?.archived ? '恢复这个分类' : '归档这个分类' }}
          </Button>
          <Button
            v-if="category && category.parentId !== null"
            variant="ghost"
            class="w-full text-danger hover:bg-paper-sunk"
            :disabled="saving"
            @click="remove"
          >
            删除这个分类
          </Button>
          <p class="text-[0.75rem] leading-relaxed text-ink-faint">
            归档可以随时恢复，只是不再出现在选择器里。删除是不可逆的，
            且只有当没有任何流水用过它时才允许。
          </p>
        </div>
      </div>

      <div class="rule-t mt-5"></div>
      <div class="page-x pt-3">
        <Button class="w-full" size="lg" :disabled="!canSave" @click="save">
          {{ saving ? '正在保存' : isEdit ? '保存修改' : '添加分类' }}
        </Button>
      </div>
    </SheetContent>
  </Sheet>
</template>
