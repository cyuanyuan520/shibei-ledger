/**
 * 异步资源。
 *
 * 三个必须处理的现实：
 *   1. 加载中 —— Neon 冷启动实测可超过 3 秒，界面必须能说明「在等」。
 *   2. 失败 —— 要能被重试，而不是把用户留在一个空白页上。
 *   3. **竞态** —— 快速连点月份切换时，先发的请求可能后到。
 *      没有守卫的话，界面会显示「三月」的抬头配上「四月」的数字，
 *      而用户完全不知道哪一半是错的。
 */
import { ref, shallowRef, type Ref } from 'vue'
import { ApiError } from '@/lib/api'

export interface Resource<T> {
  data: Ref<T | null>
  error: Ref<string | null>
  loading: Ref<boolean>
  /** 首次加载尚未完成（用于区分「初次骨架」与「切页时的旧数据」） */
  initial: Ref<boolean>
  load: () => Promise<void>
}

export function useResource<T>(fetcher: () => Promise<T>): Resource<T> {
  const data = shallowRef<T | null>(null)
  const error = ref<string | null>(null)
  const loading = ref(false)
  const initial = ref(true)

  // 每次请求递增。只有最后一次发出的请求有权写入结果。
  let sequence = 0

  async function load(): Promise<void> {
    const current = ++sequence
    loading.value = true
    error.value = null

    try {
      const result = await fetcher()
      if (current !== sequence) return
      data.value = result
      initial.value = false
    } catch (err) {
      if (current !== sequence) return
      error.value = err instanceof ApiError ? err.message : '数据加载失败，请稍后重试。'
      /*
       * 注意：失败时**不**把 initial 置 false（有测试钉住这一点）。
       *
       * `initial` 的语义是「还没有任何数据」，而不是「请求已经结束」。
       * 失败之后依然没有数据，所以它继续为 true。
       *
       * 于是视图里有一条硬要求：**错误分支必须排在使用 initial 的分支之前**。
       *
       *   v-if="error"          ← 必须最先
       *   v-else-if="initial"
       *   v-else
       *
       * 写反了的症状很难查：报错信息已经拿到了、也存在 error 里，
       * 但界面永远轮不到它，用户看到的是无限旋转的「正在读取…」。
       * 而那个转圈看起来完全正常。
       */
    } finally {
      if (current === sequence) loading.value = false
    }
  }

  return { data, error, loading, initial, load }
}
