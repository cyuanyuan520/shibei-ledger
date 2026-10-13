<script setup lang="ts">
/** 访问密钥登录页，展示会话状态与数据存储说明。 */
import { LoaderCircle } from '@lucide/vue'
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppMark from '@/components/AppMark.vue'
import ReceiptHead from '@/components/receipt/ReceiptHead.vue'
import ReceiptPaper from '@/components/receipt/ReceiptPaper.vue'
import ReceiptRule from '@/components/receipt/ReceiptRule.vue'
import { Button } from '@/components/ui/button'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const version = __APP_VERSION__

const key = ref('')
const submitting = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)

// 本地校验信息与登录失败信息合成一条显示，避免两套错误状态互相打架
const localError = ref<string | null>(null)
const errorText = computed(() => localError.value ?? session.errorMessage)

onMounted(async () => {
  await nextTick()
  // 尝试自动聚焦；iOS 无用户手势时可能忽略。
  inputEl.value?.focus()
})

function clearErrors(): void {
  localError.value = null
  session.clearError()
}

async function submit(): Promise<void> {
  if (submitting.value) return

  // 允许空值提交，并显示明确校验提示。
  const value = key.value.trim()
  if (value === '') {
    localError.value = '请输入访问密钥'
    inputEl.value?.focus()
    return
  }

  submitting.value = true
  const ok = await session.login(value)
  submitting.value = false

  if (!ok) return

  key.value = ''

  // 登录后返回原页面，仅接受站内绝对路径。
  const rawNext = route.query.next
  const next =
    typeof rawNext === 'string' && rawNext.startsWith('/') && !rawNext.startsWith('//')
      ? rawNext
      : '/'
  await router.replace(next)
}
</script>

<template>
  <div class="flex min-h-dvh flex-col px-[max(0.75rem,env(safe-area-inset-left),env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
    <div class="mx-auto flex w-full max-w-[25rem] flex-1 flex-col justify-center py-10">
      <ReceiptPaper>
        <!-- 票头：贝形标记 + 店名 -->
        <div class="flex justify-center">
          <AppMark :size="30" class="text-ink" />
        </div>

        <div class="mt-3">
          <ReceiptHead title="拾贝记账" subtitle="个人自部署账簿" :code="`v${version}`" />
        </div>

        <div class="mt-4">
          <ReceiptRule variant="perf" />
        </div>

        <form class="pt-4" novalidate @submit.prevent="submit">
          <label for="access-key" class="receipt-label block">访问密钥</label>

          <input
            id="access-key"
            ref="inputEl"
            v-model="key"
            type="password"
            name="access-key"
            autocomplete="current-password"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            :aria-invalid="errorText ? 'true' : undefined"
            aria-describedby="access-key-note"
            class="num mt-2 h-11 w-full border-b-2 border-ink bg-transparent text-[1.0625rem] text-ink"
            @input="clearErrors()"
          />

          <p
            id="access-key-note"
            class="mt-3 text-[0.75rem] leading-relaxed"
            :class="errorText ? 'alert' : 'text-ink-faint'"
          >
            {{ errorText ?? '此设备会记住登录状态。' }}
          </p>

          <Button type="submit" size="lg" class="mt-6 w-full" :disabled="submitting">
            <LoaderCircle v-if="submitting" :size="16" class="animate-spin" aria-hidden="true" />
            {{ submitting ? '正在登录' : '进入账簿' }}
          </Button>
        </form>

        <div class="pt-5">
          <ReceiptRule variant="perf" />
        </div>

        <div class="pt-3 text-center">
          <p class="machine leading-relaxed">账目保存在你自己的 PostgreSQL 数据库里</p>
          <p class="machine leading-relaxed">访问密钥仅由服务端验证</p>
        </div>

        <div class="pt-4">
          <ReceiptRule variant="perf" />
        </div>

        <p
          class="pt-4 text-center text-[0.8125rem] leading-none tracking-[0.28em] text-ink"
          style="text-indent: 0.28em"
        >
          欢迎光临
        </p>
      </ReceiptPaper>
    </div>
  </div>
</template>
