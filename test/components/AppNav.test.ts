// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import AppNav from '@/components/AppNav.vue'
import { useTxnSheet } from '@/composables/useTxnSheet'

const wrappers: VueWrapper[] = []

async function mountNav(initialPath = '/') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'overview', component: { template: '<div />' } },
      { path: '/ledger', name: 'ledger', component: { template: '<div />' } },
      { path: '/stats', name: 'stats', component: { template: '<div />' } },
      { path: '/settings', name: 'settings', component: { template: '<div />' } },
    ],
  })
  await router.push(initialPath)
  await router.isReady()
  const wrapper = mount(AppNav, { global: { plugins: [router] } })
  wrappers.push(wrapper)
  await flushPromises()
  return { router, wrapper }
}

beforeEach(() => {
  vi.useFakeTimers()
  const { open, editing } = useTxnSheet()
  open.value = false
  editing.value = null
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.useRealTimers()
})

describe('收银机屏幕风底栏与实体快捷键', () => {
  test('渲染像素 LCD 屏框、四个页签及当前页标记', async () => {
    const { wrapper } = await mountNav('/ledger')
    expect(wrapper.find('nav[aria-label="主导航"]').exists()).toBe(true)
    expect(wrapper.find('.nav-lcd-screen').exists()).toBe(true)

    const links = wrapper.findAll('a')
    expect(links.map((link) => link.text().trim())).toEqual(['概览', '流水', '统计', '设置'])
    expect(links[1]!.attributes('aria-current')).toBe('page')
    expect(links[0]!.attributes('aria-current')).toBeUndefined()
  })

  test('指针按压记一笔快捷键会保留最短下压反馈并在释放后回弹', async () => {
    const { wrapper } = await mountNav()
    const button = wrapper.find('button.nav-compose-btn')
    const keycap = wrapper.find('.nav-keycap')

    expect(button.text().trim()).toBe('记一笔')
    expect(button.classes()).not.toContain('is-pressed')
    expect(button.attributes('aria-pressed')).toBe('false')
    expect(keycap.classes()).not.toContain('nav-compose-open')

    await button.trigger('pointerdown', { button: 0 })
    expect(button.classes()).toContain('is-pressed')

    await button.trigger('pointerup')
    // 轻触释放后保留最短驻留时间，确保下压动作肉眼可见。
    expect(button.classes()).toContain('is-pressed')

    vi.advanceTimersByTime(100)
    await flushPromises()
    expect(button.classes()).not.toContain('is-pressed')
  })

  test('拖动移出按钮会立即取消按压且不打开记账面板', async () => {
    const { wrapper } = await mountNav()
    const button = wrapper.find('button.nav-compose-btn')
    const { open } = useTxnSheet()

    await button.trigger('pointerdown', { button: 0 })
    expect(button.classes()).toContain('is-pressed')

    await button.trigger('pointerleave')
    expect(button.classes()).not.toContain('is-pressed')
    expect(open.value).toBe(false)
  })

  test('点击或键盘激活记一笔会打开面板并将实体键帽切入锁止态', async () => {
    const { wrapper } = await mountNav()
    const button = wrapper.find('button.nav-compose-btn')
    const keycap = wrapper.find('.nav-keycap')
    const { open } = useTxnSheet()

    await button.trigger('keydown', { key: 'Enter' })
    expect(button.classes()).toContain('is-pressed')
    await button.trigger('click')
    await button.trigger('keyup', { key: 'Enter' })

    expect(open.value).toBe(true)
    expect(button.attributes('aria-pressed')).toBe('true')
    expect(button.classes()).toContain('is-open')
    expect(keycap.classes()).toContain('nav-compose-open')

    vi.advanceTimersByTime(100)
    await flushPromises()
    expect(button.classes()).not.toContain('is-pressed')
  })
})
