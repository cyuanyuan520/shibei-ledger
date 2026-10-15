// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import AppShell from '@/components/AppShell.vue'

const wrappers: VueWrapper[] = []
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()))

async function shell() {
  const names = ['overview', 'ledger', 'stats', 'settings']
  const router = createRouter({ history: createMemoryHistory(), routes: [{
    path: '/', component: AppShell, children: names.map((name, index) => ({
      path: index === 0 ? '' : name, name,
      component: defineComponent({ setup: () => () => h('div', { 'data-page': name }, name) }),
    })),
  }] })
  await router.push('/')
  await router.isReady()
  const wrapper = mount(defineComponent({ setup: () => () => h(RouterView) }), {
    global: { plugins: [router], stubs: { AppNav: { template: '<nav>固定导航</nav>' }, TxnSheet: true, OfflineStatus: true } },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return { router, wrapper }
}

describe('应用页面过渡', () => {
  test('子路由切换方向与导航顺序一致，导航节点不重建', async () => {
    const { router, wrapper } = await shell()
    const nav = wrapper.find('nav').element
    await router.push('/stats')
    await flushPromises()
    expect(wrapper.find('main').attributes('style')).toContain('--page-offset: 24px')
    expect(wrapper.find('[data-page="stats"]').exists()).toBe(true)
    await router.push('/ledger')
    await flushPromises()
    expect(wrapper.find('main').attributes('style')).toContain('--page-offset: -24px')
    expect(wrapper.find('nav').element).toBe(nav)
  })

  test('快速连续导航只保留最终页面，已离场内容不残留', async () => {
    const { router, wrapper } = await shell()
    await router.push('/stats')
    await router.push('/settings')
    await router.push('/ledger')
    await flushPromises()
    expect(wrapper.find('[data-page="ledger"]').exists()).toBe(true)
    expect(wrapper.find('[data-page="overview"]').exists()).toBe(false)
    expect(wrapper.find('[data-page="stats"]').exists()).toBe(false)
    expect(wrapper.find('[data-page="settings"]').exists()).toBe(false)
  })
})
