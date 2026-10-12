/**
 * 资源缓存。
 *
 * 这个模块的绝大部分代码在「**出错时怎么办**」上，而不是在「怎么存」上 ——
 * 因为缓存是那种「正常路径三行、异常路径三十行」的东西，
 * 而它的异常路径全都通向同一句话：**当作没有缓存**。
 *
 * 一个记账应用因为读不了缓存而打不开，比慢三秒严重得多。
 */
// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest'

import {
  cacheEntryCount,
  cachedAt,
  clearResourceCache,
  readCache,
  writeCache,
} from '../../src/lib/resource-cache'

beforeEach(() => {
  window.localStorage.clear()
})

describe('读写往返', () => {
  test('写进去的能原样读出来', () => {
    writeCache('a', { hello: '世界', n: 3 })
    expect(readCache('a')).toEqual({ hello: '世界', n: 3 })
  })

  test('没写过时给 null，而不是抛错', () => {
    expect(readCache('从来没有过的键')).toBeNull()
  })

  test('不同键互不干扰', () => {
    writeCache('a', 1)
    writeCache('b', 2)
    expect(readCache('a')).toBe(1)
    expect(readCache('b')).toBe(2)
  })

  test('记录写入时间，给「多久以前」的提示用', () => {
    const before = Date.now()
    writeCache('a', 1)
    const at = cachedAt('a')
    expect(at).toBeGreaterThanOrEqual(before)
    expect(at).toBeLessThanOrEqual(Date.now())
  })

  test('没有缓存时取不到时间', () => {
    expect(cachedAt('nope')).toBeNull()
  })
})

describe('坏数据一律当作「没有缓存」', () => {
  test('不是 JSON', () => {
    window.localStorage.setItem('shibei.cache.v1.bad', '{不是 json')
    expect(readCache('bad')).toBeNull()
  })

  test('是 JSON 但形状不对（少了 value）', () => {
    window.localStorage.setItem('shibei.cache.v1.bad', JSON.stringify({ at: 1 }))
    expect(readCache('bad')).toBeNull()
  })

  test('是 JSON 但 at 不是数字', () => {
    window.localStorage.setItem('shibei.cache.v1.bad', JSON.stringify({ at: '昨天', value: 1 }))
    expect(readCache('bad')).toBeNull()
  })

  test('形状不对时顺手删掉，免得每次启动都白解析一遍', () => {
    window.localStorage.setItem('shibei.cache.v1.bad', JSON.stringify({ at: 1 }))
    readCache('bad')
    expect(window.localStorage.getItem('shibei.cache.v1.bad')).toBeNull()
  })

  test('存的是 null 也算「有」—— 但要能区分出它', () => {
    // 注意：value 为 null 时 readCache 返回 null，与「没有缓存」无法区分。
    // 这是有意的：视图对 null 与「没数据」的处理本来就一样。
    writeCache('a', null)
    expect(readCache('a')).toBeNull()
  })
})

describe('配额与上限', () => {
  test('超过 8 条时丢掉最旧的', () => {
    for (let i = 0; i < 12; i += 1) {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 0, 1, 0, 0, i))
      writeCache(`k${i}`, i)
      vi.useRealTimers()
    }
    expect(cacheEntryCount()).toBeLessThanOrEqual(8)

    // 最新的那条一定还在
    expect(readCache('k11')).toBe(11)
    // 最旧的那条一定没了
    expect(readCache('k0')).toBeNull()
  })

  test('过大的条目直接不写（避免同步写几 MB 卡住主线程）', () => {
    const huge = 'x'.repeat(200 * 1024)
    writeCache('huge', huge)
    expect(readCache('huge')).toBeNull()
  })

  test('配额满时先淘汰再重试，而重试真的把值写进去了', () => {
    /*
     * ★ 必须拿实例去 spy。
     *
     * 第一版写的是 `vi.spyOn(Storage.prototype, 'setItem')` —— 而 happy-dom 的
     * `window.localStorage` 不是 `Storage` 的实例，所以那层就根本没被 mock 到。
     * 而那三条用例只断言「不抛错」，于是它们在**根本没走那条路径**时也是绿的。
     *
     * 所以这里除了「不抛错」还断言「值真的写进去了」—— 后者才能证明重试发生了。
     */
    const real = window.localStorage.setItem.bind(window.localStorage)
    let writes = 0
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation((k, v) => {
      /*
       * ★ 只对**我们的键**报配额错误。
       *
       * 第一版对所有键都报，于是 `storage()` 里的可用性探测
       * （它自己也调一次 setItem）先招了，`writeCache` 直接当作
       * 「localStorage 不可用」返回 —— 重试路径根本没走到，而 calls 恰好是 1，
       * 让「应当至少两次」这个断言红了。**这次是测试对，代码也是对的，
       * 红的是我的 mock 打得不是地方。**
       */
      if (String(k).startsWith('shibei.cache.')) {
        writes += 1
        if (writes === 1) throw new DOMException('quota', 'QuotaExceededError')
      }
      real(k, v)
    })

    writeCache('retried', { ok: true })

    expect(writes, '应当至少尝试了两次（第一次失败、淘汰后重试）').toBeGreaterThanOrEqual(2)
    expect(readCache('retried'), '重试的那一次得真的写进去').toEqual({ ok: true })
    spy.mockRestore()
  })

  test('每一次都失败时安静放弃，不留残余', () => {
    const real = window.localStorage.setItem.bind(window.localStorage)
    let writes = 0
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation((k, v) => {
      if (String(k).startsWith('shibei.cache.')) {
        writes += 1
        throw new DOMException('quota', 'QuotaExceededError')
      }
      real(k, v)
    })

    expect(() => writeCache('a', 1)).not.toThrow()
    expect(writes, '得真的试过，不然这条用例是空的').toBeGreaterThanOrEqual(2)
    spy.mockRestore()

    expect(readCache('a')).toBeNull()
  })

  test('循环引用不抛错', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => writeCache('c', circular)).not.toThrow()
  })
})

describe('localStorage 不可用', () => {
  test('被禁用时读给 null、写不抛错 —— 应用照常能跑', () => {
    // 拿**实例**去 mock。`Storage.prototype` 在 happy-dom 下拦不到它。
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })

    expect(readCache('a')).toBeNull()
    expect(() => writeCache('a', 1)).not.toThrow()
    expect(cachedAt('a')).toBeNull()
    expect(cacheEntryCount()).toBe(0)

    spy.mockRestore()
  })

  test('读也被禁时同样给 null', () => {
    const spy = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    expect(readCache('a')).toBeNull()
    spy.mockRestore()
  })
})

describe('登出必须清空', () => {
  test('clearResourceCache 清掉全部缓存条目', () => {
    writeCache('a', 1)
    writeCache('b', 2)
    expect(cacheEntryCount()).toBe(2)

    clearResourceCache()
    expect(cacheEntryCount()).toBe(0)
    expect(readCache('a')).toBeNull()
  })

  test('不碰别人的 localStorage 键', () => {
    // 我们的键有前缀，清空时不该误伤别的代码
    window.localStorage.setItem('别人的键', '要留着')
    window.localStorage.setItem('shibei.recurring.checked-on', '2026-10-12')
    writeCache('a', 1)

    clearResourceCache()

    expect(window.localStorage.getItem('别人的键')).toBe('要留着')
    expect(window.localStorage.getItem('shibei.recurring.checked-on')).toBe('2026-10-12')
  })
})
