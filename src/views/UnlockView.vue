<script setup lang="ts">
/**
 * 访问密钥页 —— 这本账簿唯一的一扇门。
 *
 * 设计上的两个刻意选择：
 *   1. 输入框不是「框」，是一条墨线。写在这条线上的东西才像登录一本账簿，
 *      而不是登录一个后台系统。也刻意不放 placeholder：一条等着被写上的空线，
 *      比一句看起来像已填入内容的提示语更准确。
 *   2. 页脚把「数据在哪里」讲清楚。自部署的人最需要知道的就是这件事。
 */
import { CircleAlert, LoaderCircle } from '@lucide/vue'
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppMark from '@/components/AppMark.vue'
import { Button } from '@/components/ui/button'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const key = ref('')
const submitting = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)

// 本地校验信息与登录失败信息合成一条显示，避免两套错误状态互相打架
const localError = ref<string | null>(null)
const errorText = computed(() => localError.value ?? session.errorMessage)

onMounted(async () => {
  await nextTick()
  // 从主屏图标点进来的人唯一想做的事就是输密钥，先把光标放好。
  // iOS 上无用户手势的聚焦常被忽略，所以这只是锦上添花，不作为依赖。
  inputEl.value?.focus()
})

function clearErrors(): void {
  localError.value = null
  session.clearError()
}

async function submit(): Promise<void> {
  if (submitting.value) return

  // 空输入不做「按钮置灰」处理：置灰不告诉任何人原因，那是一个死胡同。
  // 允许按下去，然后直接说是哪里不对。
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

  // 被守卫拦下来时记住了原目的地，登录后直接送达，不再多走一步。
  // 只接受站内绝对路径：next=//evil.com 这类值虽然不会被 vue-router
  // 当作跳转（pushState 跨源会抛 SecurityError），但让它进到这里没有好处。
  const rawNext = route.query.next
  const next =
    typeof rawNext === 'string' && rawNext.startsWith('/') && !rawNext.startsWith('//')
      ? rawNext
      : '/'
  await router.replace(next)
}
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-paper">
    <div class="mx-auto w-full max-w-2xl flex-1 px-6 pt-[16vh]">
      <div class="flex items-center gap-3">
        <AppMark :size="32" class="text-ink" />
        <p class="font-serif text-[1.625rem] leading-none font-semibold tracking-[0.18em] text-ink">
          拾贝
        </p>
      </div>
      <p class="mt-3.5 text-[0.8125rem] text-ink-soft">个人记账</p>

      <form class="mt-14" novalidate @submit.prevent="submit">
        <label for="access-key" class="block text-[0.8125rem] text-ink-soft">访问密钥</label>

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
          class="num mt-3 h-12 w-full border-b-2 border-ink bg-transparent text-[1.0625rem] text-ink outline-none focus:border-primary"
          @input="clearErrors()"
        />

        <p
          id="access-key-note"
          class="mt-3 flex items-start gap-1.5 text-[0.8125rem] leading-relaxed"
          :class="errorText ? 'text-danger' : 'text-ink-faint'"
        >
          <CircleAlert
            v-if="errorText"
            :size="15"
            :stroke-width="2"
            class="mt-px shrink-0"
            aria-hidden="true"
          />
          <span>{{ errorText ?? '登录状态会保存在这台设备上，之后不必重复输入。' }}</span>
        </p>

        <Button type="submit" size="lg" class="mt-7 w-full" :disabled="submitting">
          <LoaderCircle v-if="submitting" :size="16" class="animate-spin" aria-hidden="true" />
          {{ submitting ? '正在核对' : '进入账簿' }}
        </Button>
      </form>
    </div>

    <footer class="mx-auto w-full max-w-2xl px-6 pb-[calc(1.75rem+env(safe-area-inset-bottom))]">
      <div class="rule-t pt-4 text-[0.75rem] leading-relaxed text-ink-faint">
        <p>账目保存在你自己的 PostgreSQL 数据库里。</p>
        <p class="mt-0.5">访问密钥只在服务端比对，不会下发到浏览器。</p>
      </div>
    </footer>
  </div>
</template>
