// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import BackgroundActivity from '@/components/BackgroundActivity.vue'
import { useResource, loadingCount } from '@/composables/useResource'
import { writeCache } from '@/lib/resource-cache'

const wrappers: VueWrapper[] = []
const scopes: EffectScope[] = []

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function track<T>(fetcher: () => Promise<T>, key?: string) {
  const scope = effectScope()
  scopes.push(scope)
  return { scope, resource: scope.run(() => useResource(fetcher, key))! }
}

function mountActivity() {
  const wrapper = mount(BackgroundActivity)
  wrappers.push(wrapper)
  return wrapper
}

const updating = () => document.documentElement.hasAttribute('data-updating')

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-updating')
})

afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  localStorage.clear()
  document.documentElement.removeAttribute('data-updating')
})

describe('背景更新状态', () => {
  test('空闲时不标记更新，不渲染文字提示或占用布局', () => {
    expect(loadingCount.value).toBe(0)
    const wrapper = mountActivity()
    expect(updating()).toBe(false)
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('div').exists()).toBe(false)
  })

  test('加载开始驱动背景，完成后移除更新标记，没有正在更新文字', async () => {
    const pending = deferred<string>()
    const { resource } = track(() => pending.promise)
    const wrapper = mountActivity()
    const request = resource.load()
    expect(updating()).toBe(true)
    expect(loadingCount.value).toBe(1)
    expect(wrapper.text()).toBe('')
    pending.resolve('最新数据')
    await request
    expect(updating()).toBe(false)
    expect(loadingCount.value).toBe(0)
  })

  test('并发资源全部完成后才停止背景更新', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const a = track(() => first.promise).resource
    const b = track(() => second.promise).resource
    mountActivity()
    const requestA = a.load()
    const requestB = b.load()
    expect(loadingCount.value).toBe(2)
    first.resolve('一')
    await requestA
    expect(updating()).toBe(true)
    expect(loadingCount.value).toBe(1)
    second.resolve('二')
    await requestB
    expect(updating()).toBe(false)
  })

  test('同一资源重复请求只计一次，旧请求不停止新请求的背景反馈', async () => {
    const older = deferred<string>()
    const latest = deferred<string>()
    const queue = [older.promise, latest.promise]
    const { resource } = track(() => queue.shift()!)
    mountActivity()
    const requestA = resource.load()
    const requestB = resource.load()
    expect(loadingCount.value).toBe(1)
    older.resolve('旧值')
    await requestA
    expect(updating()).toBe(true)
    latest.resolve('新值')
    await requestB
    expect(updating()).toBe(false)
    expect(resource.data.value).toBe('新值')
  })

  test('失败和作用域退出都清理计数，不让背景永久运行', async () => {
    const failed = track(async () => { throw new Error('offline') }).resource
    mountActivity()
    await failed.load()
    expect(failed.error.value).not.toBeNull()
    expect(updating()).toBe(false)
    const pending = deferred<string>()
    const { scope, resource } = track(() => pending.promise)
    const request = resource.load()
    expect(updating()).toBe(true)
    scope.stop()
    expect(updating()).toBe(false)
    pending.resolve('迟到数据')
    await request
    expect(loadingCount.value).toBe(0)
  })

  test('缓存只读不会启动动效，实际后台读取时才启动', async () => {
    writeCache('activity-cache', '缓存')
    const pending = deferred<string>()
    const { resource } = track(() => pending.promise, 'activity-cache')
    mountActivity()
    expect(resource.stale.value).toBe(true)
    expect(updating()).toBe(false)
    const request = resource.load()
    expect(updating()).toBe(true)
    pending.resolve('刷新后')
    await request
    expect(updating()).toBe(false)
  })

  test('更新状态控制器挂在应用根部，外壳不再挂文字提示', () => {
    const app = readFileSync(join(process.cwd(), 'src/App.vue'), 'utf8')
    const shell = readFileSync(join(process.cwd(), 'src/components/AppShell.vue'), 'utf8')
    expect(app).toContain('<BackgroundActivity />')
    expect(shell).not.toContain('StaleHint')
  })
})
