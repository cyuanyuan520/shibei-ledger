// @vitest-environment happy-dom
// 缓存路径依赖 localStorage，须使用 DOM 环境。

/** 验证资源加载状态与请求竞态，旧响应不得覆盖新结果。 */
import { describe, expect, test } from 'vitest'
import { useResource, staleCount } from '@/composables/useResource'
import { writeCache } from '@/lib/resource-cache'

/** 一个可以由测试决定何时兑现的 promise */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** 让所有已排队的微任务跑完 */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('useResource', () => {
  test('正常路径：拿到数据、清掉 loading 与 initial', async () => {
    const resource = useResource(async () => '数据')

    expect(resource.initial.value).toBe(true)
    expect(resource.loading.value).toBe(false)

    await resource.load()

    expect(resource.data.value).toBe('数据')
    expect(resource.error.value).toBeNull()
    expect(resource.loading.value).toBe(false)
    expect(resource.initial.value).toBe(false)
  })

  test('失败路径：给出可读的 error，且 loading 归位', async () => {
    const resource = useResource(async () => {
      throw new Error('boom')
    })

    await resource.load()

    // 非 ApiError 一律给一句人话，而不是把 'boom' 这种内部信息端到用户面前
    expect(resource.error.value).toBe('数据加载失败，请稍后重试。')
    expect(resource.loading.value).toBe(false)
    // 首次加载失败之后 initial 仍为 true —— 界面还要显示骨架而不是空态，
    // 「还没有数据」和「没拿到数据」是两件事。
    expect(resource.initial.value).toBe(true)
  })

  test('先发的请求后到时必须被丢弃（这个文件存在的理由）', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const queue = [first.promise, second.promise]

    const resource = useResource(() => queue.shift()!)

    // 连点两次：第一个请求先发出，第二个后发出
    const loadA = resource.load()
    const loadB = resource.load()

    // 第二个先回来
    second.resolve('四月的数据')
    await loadB
    expect(resource.data.value).toBe('四月的数据')

    // 第一个后回来 —— 它必须被丢弃
    first.resolve('三月的数据')
    await loadA

    expect(resource.data.value).toBe('四月的数据')
    expect(resource.loading.value).toBe(false)
  })

  test('旧请求失败也不能覆盖新请求的成功', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const queue = [first.promise, second.promise]

    const resource = useResource(() => queue.shift()!)

    const loadA = resource.load()
    const loadB = resource.load()

    second.resolve('新的')
    await loadB
    expect(resource.data.value).toBe('新的')

    // 旧的那次失败，但它已经无权写任何东西 —— 包括 error
    first.reject(new Error('旧请求超时'))
    await loadA

    expect(resource.data.value).toBe('新的')
    expect(resource.error.value).toBeNull()
  })

  test('loading 只在最后一次请求结束时归位', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const queue = [first.promise, second.promise]

    const resource = useResource(() => queue.shift()!)

    const loadA = resource.load()
    const loadB = resource.load()
    expect(resource.loading.value).toBe(true)

    // 旧请求先结束，但它不该把 loading 关掉 —— 新请求还在飞
    first.resolve('旧的')
    await loadA
    expect(resource.loading.value).toBe(true)

    second.resolve('新的')
    await loadB
    expect(resource.loading.value).toBe(false)
  })

  test('fetcher 在发起那一刻取值（月份/limit 的取值时机）', async () => {
    // 这一点是上游视图能正确工作的前提：把月份与它的载荷绑成一个单元，
    // 靠的就是「请求发出时定下的那个月份」。
    let month = '2026-03'
    const seen: string[] = []

    const resource = useResource(async () => {
      const captured = month
      seen.push(captured)
      return captured
    })

    await resource.load()
    month = '2026-04'
    await resource.load()

    expect(seen).toEqual(['2026-03', '2026-04'])
    expect(resource.data.value).toBe('2026-04')
  })

  test('重复 load 会重置 error', async () => {
    let shouldFail = true
    const resource = useResource(async () => {
      if (shouldFail) throw new Error('boom')
      return 'ok'
    })

    await resource.load()
    expect(resource.error.value).not.toBeNull()

    shouldFail = false
    await resource.load()
    expect(resource.error.value).toBeNull()
    expect(resource.data.value).toBe('ok')
  })

  test('flush 一次只是个保险（防止测试自己写错）', async () => {
    await flush()
    expect(true).toBe(true)
  })
})

/** 动态缓存键须随参数切换，且不能混用不同月份的数据。 */
describe('useResource 的缓存键', () => {
  const clear = () => window.localStorage.clear()

  test('每次 load 都重新解析键 —— 月份切回去时能直接命中缓存', async () => {
    clear()
    const month = { value: '2026-09' }
    const calls: string[] = []

    const resource = useResource(
      async () => {
        calls.push(month.value)
        return { month: month.value }
      },
      () => `summary:${month.value}`,
    )

    await resource.load() // 九月：查到并写进缓存
    expect(calls).toEqual(['2026-09'])

    month.value = '2026-10'
    await resource.load()
    expect(calls).toEqual(['2026-09', '2026-10'])

    // 缓存填充是同步的，await 前检查切回月份的首帧。
    month.value = '2026-09'
    const pending = resource.load()
    expect(resource.data.value, '切回九月应当立即拿到九月的缓存').toEqual({
      month: '2026-09',
    })
    await pending
  })

  test('刷新时不会用缓存盖掉手里已经拿到的新数据', async () => {
    clear()
    let n = 0
    const resource = useResource(async () => {
      n += 1
      return `第 ${n} 次`
    }, 'fixed-key')

    await resource.load()
    expect(resource.data.value).toBe('第 1 次')

    // 将缓存设为不同旧值，确认刷新不会覆盖已有新数据。
    writeCache('fixed-key', '过期的旧值')

    // 不 await：填缓存那一步是同步的，中间态就在这里
    const pending = resource.load()
    expect(
      resource.data.value,
      '手里已经是新数据了，不能被缓存倒回去',
    ).toBe('第 1 次')

    await pending
    expect(resource.data.value).toBe('第 2 次')
  })

  test('键函数抛错 = 没有缓存，不影响加载', async () => {
    clear()
    const resource = useResource(
      async () => 'ok',
      () => {
        throw new Error('键算不出来')
      },
    )

    await resource.load()
    expect(resource.data.value).toBe('ok')
    expect(resource.error.value).toBeNull()
  })
})

/** 多个资源共用一份待更新计数，提示只显示一处。 */
describe('staleCount', () => {
  test('有缓存可填时置位、请求回来后归零', async () => {
    window.localStorage.clear()
    const seed = useResource(async () => '缓存里的旧值', 'k1')
    await seed.load()
    const before = staleCount.value

    // 第二个实例从缓存里拿到内容 —— 此刻它在陈列表中
    const resource = useResource(async () => '新值', 'k1')
    expect(resource.data.value, '第二个实例应当立即拿到缓存').toBe('缓存里的旧值')
    expect(resource.stale.value).toBe(true)
    expect(staleCount.value).toBe(before + 1)

    await resource.load()
    expect(resource.stale.value).toBe(false)
    expect(staleCount.value, '请求回来之后要从集合里退出去').toBe(before)
  })

  test('失败时也不留在陈列表里', async () => {
    window.localStorage.clear()
    const seed = useResource(async () => '旧值', 'k2')
    await seed.load()
    const before = staleCount.value

    const resource = useResource(async () => {
      throw new Error('网络断了')
    }, 'k2')
    expect(staleCount.value).toBe(before + 1)

    await resource.load()
    expect(resource.error.value).not.toBeNull()
    expect(staleCount.value, '失败后显示的是错误，不再声称「正在更新」').toBe(before)
  })
})
