<script setup lang="ts">
/**
 * 设置 —— Phase 1 就承担真实职责。
 *
 * 自部署项目最常见的失败是「环境变量没配好」和「连接串写错」，
 * 而部署者能看到的往往只有一句 500。所以这里把服务端自检结果原样摊开：
 * 数据库通不通、缺哪个变量，一眼可见。
 *
 * 刻意不复用 apiFetch：自检接口在未就绪时返回 503，而「未就绪」正是
 * 我们最需要读取并展示的那一种响应。为了一个诊断接口放宽错误处理是值得的。
 */
import { LogOut } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LedgerHead from '@/components/LedgerHead.vue'
import { Button } from '@/components/ui/button'
import { useSessionStore } from '@/stores/session'

interface HealthResponse {
  ready: boolean
  database: 'ok' | 'error' | 'skipped'
  missingEnvVars: string[]
  accessConfigured: boolean
  authenticated: boolean
}

const version = __APP_VERSION__

const session = useSessionStore()
const router = useRouter()

const health = ref<HealthResponse | null>(null)
const healthError = ref<string | null>(null)
const loading = ref(true)
const loggingOut = ref(false)

onMounted(async () => {
  try {
    const response = await fetch('/api/health', { credentials: 'same-origin' })
    health.value = (await response.json()) as HealthResponse
  } catch {
    healthError.value = '无法连接服务端，请检查部署状态。'
  } finally {
    loading.value = false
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
  <div class="pb-8">
    <LedgerHead title="设置" />

    <!-- 运行状态 -->
    <section class="page-x mt-6" aria-labelledby="settings-runtime">
      <h2 id="settings-runtime" class="font-serif text-[0.9375rem] font-semibold text-ink">
        运行状态
      </h2>
      <div class="rule-t mt-2.5"></div>

      <p v-if="loading" class="py-3 text-[0.8125rem] text-ink-faint">正在读取自检结果…</p>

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
            <dd
              class="text-[0.9375rem]"
              :class="health.accessConfigured ? 'text-ink' : 'text-danger'"
            >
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

    <!-- 会话 -->
    <section class="page-x mt-8" aria-labelledby="settings-session">
      <h2 id="settings-session" class="font-serif text-[0.9375rem] font-semibold text-ink">
        这台设备
      </h2>
      <div class="rule-t mt-2.5"></div>

      <p class="pt-3 text-[0.8125rem] leading-relaxed text-ink-soft">
        退出后需要重新输入访问密钥。账目本身不受影响。
      </p>

      <Button
        variant="outline"
        size="lg"
        class="mt-3.5 w-full"
        :disabled="loggingOut"
        @click="logout"
      >
        <LogOut :size="16" aria-hidden="true" />
        {{ loggingOut ? '正在退出' : '退出登录' }}
      </Button>
    </section>

    <!-- 关于 -->
    <section class="page-x mt-8" aria-labelledby="settings-about">
      <h2 id="settings-about" class="font-serif text-[0.9375rem] font-semibold text-ink">关于</h2>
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
  </div>
</template>
