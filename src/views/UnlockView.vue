<script setup lang="ts">
/**
 * 访问密钥页 —— 这本账簿唯一的一扇门。
 *
 * 它也是一张小票：从打印机里吐出来的第一张纸，上面印着「请输入密钥」。
 * 于是整本账簿从第一屏起就是同一套语言 —— 用户看到的第一个界面
 * 就已经是那叠纸的第一张。
 *
 * 两个保留的刻意选择：
 *   1. 输入框不是「框」，是一条墨线。写在这条线上的东西才像登录一本账簿，
 *      而不是登录一个后台系统。也刻意不放 placeholder：一条等着被写上的空线，
 *      比一句看起来像已填入内容的提示语更准确。
 *   2. 页脚把「数据在哪里」讲清楚。自部署的人最需要知道的就是这件事。
 */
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
  <div class="flex min-h-dvh flex-col px-3">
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

          <!-- 一条墨线，而不是一个框。写在线上的东西才像登录一本账簿。 -->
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
            class="num mt-2 h-11 w-full border-b-2 border-ink bg-transparent text-[1.0625rem] text-ink outline-none"
            @input="clearErrors()"
          />

          <p
            id="access-key-note"
            class="mt-3 text-[0.75rem] leading-relaxed"
            :class="errorText ? 'alert' : 'text-ink-faint'"
          >
            {{ errorText ?? '登录状态会保存在这台设备上，之后不必重复输入。' }}
          </p>

          <Button type="submit" size="lg" class="mt-6 w-full" :disabled="submitting">
            <LoaderCircle v-if="submitting" :size="16" class="animate-spin" aria-hidden="true" />
            {{ submitting ? '正在核对' : '进入账簿' }}
          </Button>
        </form>

        <div class="pt-5">
          <ReceiptRule variant="perf" />
        </div>

        <div class="pt-3 text-center">
          <p class="machine leading-relaxed">账目保存在你自己的 PostgreSQL 数据库里</p>
          <p class="machine leading-relaxed">访问密钥只在服务端比对，不会下发到浏览器</p>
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
