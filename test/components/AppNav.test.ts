// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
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
  return wrapper
}

beforeEach(() => {
  const { open, editing } = useTxnSheet()
  open.value = false
  editing.value = null
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
})

describe('底部导航', () => {
  test('渲染四个页签及当前页标记', async () => {
    const wrapper = await mountNav('/ledger')
    expect(wrapper.find('nav[aria-label="主导航"]').exists()).toBe(true)

    const links = wrapper.findAll('a')
    expect(links.map((link) => link.text().trim())).toEqual(['概览', '流水', '统计', '设置'])
    expect(links[1]!.attributes('aria-current')).toBe('page')
    expect(links[0]!.attributes('aria-current')).toBeUndefined()
  })

  test('点击记一笔会打开记账面板', async () => {
    const wrapper = await mountNav()
    const button = wrapper.get('button')
    const { open } = useTxnSheet()

    expect(button.text()).toBe('记一笔')
    expect(button.attributes('aria-haspopup')).toBe('dialog')
    await button.trigger('click')
    expect(open.value).toBe(true)
  })
})
