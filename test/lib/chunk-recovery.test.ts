// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import { isChunkLoadError, recoverFromChunkError } from '@/lib/chunk-recovery'

describe('分包失效恢复', () => {
  test('准确识别动态导入与预加载错误', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/StatsView-abc.js'))).toBe(true)
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/index.css'))).toBe(true)
    expect(isChunkLoadError(new Error('普通业务错误'))).toBe(false)
  })

  test('在线时触发一次跳转恢复，冷却期内不重复刷新，离线时不刷新', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
    }
    const navigate = vi.fn()

    expect(recoverFromChunkError('/stats', { online: false, now: 10_000, storage, navigate })).toBe(false)
    expect(navigate).not.toHaveBeenCalled()

    expect(recoverFromChunkError('/stats', { online: true, now: 10_000, storage, navigate })).toBe(true)
    expect(navigate).toHaveBeenCalledWith('/stats')

    // 15 秒冷却期内不重复触发，避免死循环
    expect(recoverFromChunkError('/stats', { online: true, now: 20_000, storage, navigate })).toBe(false)
    expect(navigate).toHaveBeenCalledTimes(1)

    // 超过冷却期后允许再次恢复
    expect(recoverFromChunkError('/settings', { online: true, now: 30_000, storage, navigate })).toBe(true)
    expect(navigate).toHaveBeenLastCalledWith('/settings')
  })
})
