<script setup lang="ts">
/**
 * 设置 —— 账簿的维护台。
 *
 * 三件事按「用户多久用一次」排序：账户、分类、运行状态。
 *
 * 自部署项目最常见的失败是「环境变量没配好」和「连接串写错」，
 * 而部署者能看到的往往只有一句 500。所以运行状态把服务端自检结果原样摊开：
 * 数据库通不通、缺哪个变量，一眼可见。
 * 刻意不复用 apiFetch：自检接口在未就绪时返回 503，而「未就绪」正是
 * 我们最需要读取并展示的那一种响应。为了一个诊断接口放宽错误处理是值得的。
 */
import { ChevronDown, ChevronRight, LogOut, Plus } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import AccountSheet from '@/components/AccountSheet.vue'
import CategorySheet from '@/components/CategorySheet.vue'
import LedgerHead from '@/components/LedgerHead.vue'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { resolveIcon } from '@/lib/icons'
import { formatYuanWithSymbol } from '@/lib/money'
import { useLedgerStore } from '@/stores/ledger'
import { useSessionStore } from '@/stores/session'
import { ACCOUNT_KIND_LABELS } from '@shared/domain'
import type { AccountDto, CategoryDto, CategoryNodeDto } from '@shared/contracts'

interface HealthResponse {
  ready: boolean
  database: 'ok' | 'error' | 'skipped'
  missingEnvVars: string[]
  accessConfigured: boolean
  authenticated: boolean
}

const version = __APP_VERSION__

const session = useSessionStore()
const ledger = useLedgerStore()
const router = useRouter()

const health = ref<HealthResponse | null>(null)
const healthError = ref<string | null>(null)
const healthLoading = ref(true)
const loggingOut = ref(false)

// ── 账户 ────────────────────────────────────────────────────────────────────

const accountSheetOpen = ref(false)
const editingAccount = ref<AccountDto | null>(null)

function openAccount(account: AccountDto | null): void {
  editingAccount.value = account
  accountSheetOpen.value = true
}

// ── 分类 ────────────────────────────────────────────────────────────────────

const categoryKind = ref<'expense' | 'income'>('expense')
const categorySheetOpen = ref(false)
const editingCategory = ref<CategoryDto | null>(null)
const parentCategory = ref<CategoryNodeDto | null>(null)
const expanded = ref<Set<string>>(new Set())

const nodes = computed(() =>
  categoryKind.value === 'expense' ? ledger.tree.expense : ledger.tree.income,
)

function toggleExpand(id: string): void {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}

function openCategory(category: CategoryDto | null, parent: CategoryNodeDto | null): void {
  editingCategory.value = category
  parentCategory.value = parent
  categorySheetOpen.value = true
}

/**
 * 从树上按 id 找到完整的分类记录（树上的一级缺少 archived 等字段）。
 *
 * 拿不到就直接不打开面板。反过来的话，`openCategory(null, null)` 会让面板
 * 渲染成「添加一级分类」—— 用户点的是「编辑」，却会提交出一个新分类。
 *
 * 今天这不可达（树与 categoryById 同源），但「找不到」被映射成「新建」这个
 * fallback 形状本身就是错的，不该留着。
 */
function editCategory(id: string): void {
  const category = ledger.categoryById.get(id)
  if (!category) {
    toast.error('这个分类的数据还没载入，请稍后重试。')
    return
  }
  openCategory(category, null)
}

// ── 运行状态 ────────────────────────────────────────────────────────────────

onMounted(async () => {
  void ledger.ensure()
  try {
    const response = await fetch('/api/health', { credentials: 'same-origin' })
    health.value = (await response.json()) as HealthResponse
  } catch {
    healthError.value = '无法连接服务端，请检查部署状态。'
  } finally {
    healthLoading.value = false
  }
})

const databaseText = computed(() => {
  if (health.value === null) return null
  switch (health.value.database) {
    case 'ok':
      return '连通'
    case 'error':
      return '连接失败'
    default:
      return '未配置'
  }
})

const databaseOk = computed(() => health.value?.database === 'ok')
const envText = computed(() => {
  if (health.value === null) return null
  const missing = health.value.missingEnvVars.length
  return missing === 0 ? '齐全' : `缺少 ${missing} 项`
})
const accessText = computed(() => {
  if (health.value === null) return null
  return health.value.accessConfigured ? '已配置' : '未配置'
})

async function logout(): Promise<void> {
  loggingOut.value = true
  await session.logout()
  loggingOut.value = false
  await router.replace({ name: 'unlock' })
}
</script>

<template>
  <div class="pb-10">
    <LedgerHead title="设置" />

    <!-- ══ 账户 ══════════════════════════════════════════════════════════ -->
    <section class="page-x mt-6" aria-labelledby="settings-accounts">
      <div class="flex items-baseline justify-between gap-4">
        <h2 id="settings-accounts" class="ledger-section-title">账户</h2>
        <button
          type="button"
          class="flex items-center gap-1 text-[0.75rem] text-ink-soft transition-colors active:text-ink"
          @click="openAccount(null)"
        >
          <Plus :size="13" :stroke-width="2" aria-hidden="true" />
          添加
        </button>
      </div>
      <div class="rule-t mt-2.5"></div>

      <p
        v-if="ledger.loading && ledger.accounts.length === 0 && !ledger.error"
        class="py-3 text-[0.8125rem] text-ink-faint"
      >
        正在载入账户…
      </p>

      <!-- 错误态排在空态之前：失败时不能让界面说出「还没有账户」这句假话 -->
      <div v-else-if="ledger.error" class="py-3">
        <p class="text-[0.8125rem] text-danger">{{ ledger.error }}</p>
        <Button variant="outline" size="sm" class="mt-3" @click="ledger.ensure()">
          重新载入
        </Button>
      </div>

      <ul v-else class="divide-y divide-rule-soft">
        <li v-for="account in ledger.accounts" :key="account.id">
          <button
            type="button"
            class="flex w-full items-center gap-3 py-3 text-left transition-colors active:bg-paper-sunk"
            @click="openAccount(account)"
          >
            <component
              :is="resolveIcon(account.icon)"
              :size="17"
              :stroke-width="1.6"
              class="shrink-0 text-ink-faint"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[0.9375rem]" :class="account.archived ? 'text-ink-faint' : 'text-ink'">
                {{ account.name }}
                <span v-if="account.archived" class="ml-1.5 text-[0.75rem]">已归档</span>
              </span>
              <span class="mt-0.5 block text-[0.75rem] text-ink-faint">
                {{ ACCOUNT_KIND_LABELS[account.kind] }}
                <template v-if="!account.includeInNetWorth"> · 不计入净资产</template>
                <template v-if="account.transactionCount > 0"> · {{ account.transactionCount }} 笔</template>
              </span>
            </span>
            <span class="num shrink-0 text-[0.9375rem]" :class="account.balanceCents < 0 ? 'text-danger' : 'text-ink'">
              {{ formatYuanWithSymbol(account.balanceCents) }}
            </span>
          </button>
        </li>
      </ul>

      <p class="pt-2.5 text-[0.75rem] leading-relaxed text-ink-faint">
        账户余额由流水推导，不需要手工维护。
        <template v-if="ledger.netWorthCents !== 0">
          当前净资产
          <span class="num text-ink-soft">{{ formatYuanWithSymbol(ledger.netWorthCents) }}</span>。
        </template>
      </p>
    </section>

    <!-- ══ 分类 ══════════════════════════════════════════════════════════ -->
    <section class="page-x mt-9" aria-labelledby="settings-categories">
      <div class="flex items-baseline justify-between gap-4">
        <h2 id="settings-categories" class="ledger-section-title">分类</h2>
        <button
          type="button"
          class="flex items-center gap-1 text-[0.75rem] text-ink-soft transition-colors active:text-ink"
          @click="openCategory(null, null)"
        >
          <Plus :size="13" :stroke-width="2" aria-hidden="true" />
          添加一级
        </button>
      </div>
      <div class="rule-t mt-2.5"></div>

      <Tabs v-model="categoryKind" class="mt-3">
        <!--
          标签页的外观全部在 main.css 里按 data-slot 接管了
          （库默认是灰底胶囊分段控件，与账簿语言冲突），
          所以这里不写一长串 data-[state=...] 覆盖 —— 那种写法会随着
          库版本变动而失效，而且同一个调整要重复两遍。
        -->
        <TabsList>
          <TabsTrigger value="expense" class="text-[0.875rem]">支出</TabsTrigger>
          <TabsTrigger value="income" class="text-[0.875rem]">收入</TabsTrigger>
        </TabsList>

        <TabsContent v-for="kindValue in ['expense', 'income'] as const" :key="kindValue" :value="kindValue" class="mt-0">
          <ul class="divide-y divide-rule-soft">
            <li v-for="node in nodes" :key="node.id">
              <!-- 一级分类 -->
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center gap-2.5 py-3 text-left transition-colors active:bg-paper-sunk"
                  :aria-expanded="expanded.has(node.id)"
                  @click="toggleExpand(node.id)"
                >
                  <component
                    :is="expanded.has(node.id) ? ChevronDown : ChevronRight"
                    :size="14"
                    :stroke-width="1.9"
                    class="shrink-0 text-ink-faint"
                    aria-hidden="true"
                  />
                  <component
                    :is="resolveIcon(node.icon)"
                    :size="17"
                    :stroke-width="1.6"
                    class="shrink-0 text-ink-soft"
                    aria-hidden="true"
                  />
                  <span class="truncate text-[0.9375rem] text-ink">{{ node.name }}</span>
                  <span class="num shrink-0 text-[0.75rem] text-ink-faint">
                    {{ node.children.length }}
                  </span>
                </button>
                <button
                  type="button"
                  class="flex size-8 shrink-0 items-center justify-center text-ink-faint transition-colors active:bg-paper-sunk"
                  :aria-label="`编辑${node.name}`"
                  @click="editCategory(node.id)"
                >
                  <span class="text-[0.75rem]">编辑</span>
                </button>
              </div>

              <!-- 子目 -->
              <ul v-if="expanded.has(node.id)" class="pb-2">
                <li v-for="child in node.children" :key="child.id">
                  <div class="flex items-center gap-2 pl-9">
                    <button
                      type="button"
                      class="min-w-0 flex-1 py-2.5 text-left text-[0.875rem] text-ink-soft transition-colors active:bg-paper-sunk"
                      @click="editCategory(child.id)"
                    >
                      <span class="truncate">{{ child.name }}</span>
                      <span v-if="child.isSystem" class="ml-2 text-[0.6875rem] text-ink-faint">内置</span>
                    </button>
                  </div>
                </li>
                <li>
                  <button
                    type="button"
                    class="flex w-full items-center gap-1.5 py-2.5 pl-9 text-left text-[0.8125rem] text-ink-faint transition-colors active:bg-paper-sunk"
                    @click="openCategory(null, node)"
                  >
                    <Plus :size="13" :stroke-width="1.9" aria-hidden="true" />
                    在「{{ node.name }}」下添加子目
                  </button>
                </li>
              </ul>
            </li>
          </ul>
        </TabsContent>
      </Tabs>

      <p class="pt-3 text-[0.75rem] leading-relaxed text-ink-faint">
        分类只有两级。内置分类可以改名、可以归档，改名不会让它复活成两条。
      </p>
    </section>

    <!-- ══ 运行状态 ══════════════════════════════════════════════════════ -->
    <section class="page-x mt-9" aria-labelledby="settings-runtime">
      <h2 id="settings-runtime" class="ledger-section-title">运行状态</h2>
      <div class="rule-t mt-2.5"></div>

      <p v-if="healthLoading" class="py-3 text-[0.8125rem] text-ink-faint">正在读取自检结果…</p>
      <p v-else-if="healthError" class="py-3 text-[0.8125rem] text-danger">{{ healthError }}</p>

      <template v-else-if="health">
        <dl class="divide-y divide-rule-soft">
          <div class="flex items-baseline justify-between gap-4 py-3">
            <dt class="text-[0.9375rem] text-ink-soft">数据库</dt>
            <dd class="text-[0.9375rem]" :class="databaseOk ? 'text-ink' : 'text-danger'">
              {{ databaseText }}
            </dd>
          </div>
          <div class="flex items-baseline justify-between gap-4 py-3">
            <dt class="text-[0.9375rem] text-ink-soft">环境变量</dt>
            <dd
              class="text-[0.9375rem]"
              :class="health.missingEnvVars.length === 0 ? 'text-ink' : 'text-danger'"
            >
              {{ envText }}
            </dd>
          </div>
          <div class="flex items-baseline justify-between gap-4 py-3">
            <dt class="text-[0.9375rem] text-ink-soft">访问控制</dt>
            <dd class="text-[0.9375rem]" :class="health.accessConfigured ? 'text-ink' : 'text-danger'">
              {{ accessText }}
            </dd>
          </div>
        </dl>

        <p v-if="health.missingEnvVars.length > 0" class="pt-3 text-[0.8125rem] leading-relaxed">
          <span class="text-danger">请在部署环境里补上这些变量：</span>
          <span class="num mt-1 block text-[0.75rem] text-ink-soft">
            {{ health.missingEnvVars.join('、') }}
          </span>
        </p>
        <p v-else-if="!databaseOk" class="pt-3 text-[0.8125rem] leading-relaxed text-ink-soft">
          检查 DATABASE_URL 是否用了 pooler 主机名（地址里带 -pooler），
          以及连接串末尾是否保留 <span class="num text-[0.75rem]">sslmode=require</span>。
        </p>
        <p v-else class="pt-3 text-[0.8125rem] leading-relaxed text-ink-faint">
          数据库连通、环境变量齐全，这本账簿可以正常使用。
        </p>
      </template>
    </section>

    <!-- ══ 这台设备 ══════════════════════════════════════════════════════ -->
    <section class="page-x mt-9" aria-labelledby="settings-session">
      <h2 id="settings-session" class="ledger-section-title">这台设备</h2>
      <div class="rule-t mt-2.5"></div>

      <p class="pt-3 text-[0.8125rem] leading-relaxed text-ink-soft">
        退出后需要重新输入访问密钥。账目本身不受影响。
      </p>

      <Button variant="outline" size="lg" class="mt-3.5 w-full" :disabled="loggingOut" @click="logout">
        <LogOut :size="16" aria-hidden="true" />
        {{ loggingOut ? '正在退出' : '退出登录' }}
      </Button>
    </section>

    <!-- ══ 关于 ══════════════════════════════════════════════════════════ -->
    <section class="page-x mt-9" aria-labelledby="settings-about">
      <h2 id="settings-about" class="ledger-section-title">关于</h2>
      <div class="rule-t mt-2.5"></div>

      <dl class="divide-y divide-rule-soft">
        <div class="flex items-baseline justify-between gap-4 py-3">
          <dt class="text-[0.9375rem] text-ink-soft">版本</dt>
          <dd class="num text-[0.9375rem] text-ink">{{ version }}</dd>
        </div>
        <div class="flex items-baseline justify-between gap-4 py-3">
          <dt class="text-[0.9375rem] text-ink-soft">许可证</dt>
          <dd class="text-[0.9375rem] text-ink">MIT</dd>
        </div>
      </dl>

      <div class="rule-settle mt-4"></div>
      <p class="pt-3 text-[0.75rem] leading-relaxed text-ink-faint">
        账目只存放在你自己的数据库里。
      </p>
    </section>

    <AccountSheet v-model:open="accountSheetOpen" :account="editingAccount" />
    <CategorySheet
      v-model:open="categorySheetOpen"
      :category="editingCategory"
      :parent="parentCategory"
      :kind="categoryKind"
    />
  </div>
</template>
