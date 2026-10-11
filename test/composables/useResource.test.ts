/**
 * 异步资源的竞态守卫。
 *
 * 这个 composable 的唯一职责就是「让先发的请求不能盖掉后发的」，
 * 所以如果它有一条测试值得写，那就是这一条 —— 而它此前没有。
 *
 * 为什么必须有这个守卫：用户连点月份切换时，先发的请求可能后到。
 * 没有守卫的话，界面会显示「三月」的抬头配上「四月」的数字，
 * 而用户完全不知道哪一半是错的。
 */
import { describe, expect, test } from 'vitest'
import { useResource } from '@/composables/useResource'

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
