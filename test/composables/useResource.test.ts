// @vitest-environment happy-dom
//
// ★ 显式声明 DOM 环境。
//   这个文件原本不需要 DOM —— 它测的是竞态守卫与 loading/initial 状态。
//   但接上「先给旧的」之后，缓存路径必须真的读一次 localStorage：
//   而 `resource-cache` 本身就是个要碰 DOM 的模块，所以这份保证本来就不成立。
//   写出来之后，命令行传 --environment node 也得到同样的结果。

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

/**
 * ★ 缓存键是**函数**，不是字符串。
 *
 * 第一版签名写成 `cacheKey?: string`，接进视图时才发现：三个视图的
 * fetcher 都是**调用时才读** `month.value`，而不是 setup 时定下来。
 * 一个静态字符串只能描述「一开始那个月」—— 切到十月再切回九月，
 * 缓存与手里那份数据就对不上了。
 *
 * 而这种错**不会报警**：它只是安静地少命中一次，或更糟——
 * 命中一个不相干的月份。所以下面每一条都是拿两个不同的键去碰。
 */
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

    /*
     * 切回九月。缓存里应当还留着九月的响应 ——
     * 这一条就是「键里必须含月份」的证据：若键是静态字符串，
     * 十月的写入会盖掉九月的，切回来就只剩十月的数字。
     *
     * 断言写在 `await` **之前**，因为填缓存那一步是同步的
     * —— 「先给旧的」的全部意义就在于是同步发生的。
     */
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

    /*
     * ★ 让缓存里的值与手里的值**不同**。
     *
     * 第一版没做这一步，于是第二次 load 时缓存里恰好也是 `1`，
     * 就算真的被盖了，最终断言也看不出来 —— 而反向验证（拿掉 dataKey 守卫）
     * 确实**没有变红**，才发现这条测试是空的。
     *
     * 模拟的是「另一个标签页写了更旧的数据」或「上一次写入早于本次刷新」。
     */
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

/**
 * ★ 全局陈旧计数。
 *
 * 底部那条「正在更新」读它。它必须是**全局一个数**，
 * 而不是每个视图各画一条 —— 两个资源同时陈旧时会出现两条提示。
 */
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
