// @vitest-environment happy-dom
// 组件挂载依赖 DOM 环境。

/** 验证缓存更新提示的显示条件与全局挂载。 */
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, beforeEach } from 'vitest'
import StaleHint from '@/components/StaleHint.vue'
import { useResource, staleCount } from '@/composables/useResource'

const ROOT = join(import.meta.dirname, '..', '..')

beforeEach(() => {
  window.localStorage.clear()
})

describe('StaleHint', () => {
  test('屏幕上的数字是缓存来的时，它出现', async () => {
    // 先种一份缓存
    const seed = useResource(async () => '缓存里的旧值', 'hint-key')
    await seed.load()
    expect(staleCount.value, '种完缓存后不该还有陈旧资源').toBe(0)

    // 第二个实例会同步从缓存里拿到内容 —— 此刻它是陈旧的
    const resource = useResource(async () => '新值', 'hint-key')
    expect(resource.stale.value).toBe(true)

    const wrapper = mount(StaleHint)
    expect(wrapper.find('[data-testid="stale-hint"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('正在更新')

    // 请求完成后移除提示。
    await resource.load()
    expect(resource.stale.value).toBe(false)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="stale-hint"]').exists()).toBe(false)
  })

  test('不陈旧时它完全不渲染', () => {
    expect(staleCount.value).toBe(0)
    const wrapper = mount(StaleHint)
    expect(wrapper.find('[data-testid="stale-hint"]').exists()).toBe(false)
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    // 一点文字都不留 —— 一个存在但不可见的元素会变成布局里的未知量
    expect(wrapper.text()).toBe('')
  })

  test('它是 aria-live 的 —— 读屏用户也该知道数字在刷新', async () => {
    const seed = useResource(async () => '旧值', 'aria-key')
    await seed.load()
    const resource = useResource(async () => '新值', 'aria-key')
    expect(resource.stale.value).toBe(true)

    const wrapper = mount(StaleHint)
    const el = wrapper.find('[role="status"]')
    expect(el.exists(), '视线之外的提示只能靠读屏发现，它得自己说出来').toBe(true)
    expect(el.attributes('aria-live')).toBe('polite')

    // 收尾：把刚造出来的陈旧状态清掉，别漏给后面的用例
    await resource.load()
  })

  test('外壳真的把它挂上去了', () => {
    const shell = readFileSync(join(ROOT, 'src', 'components', 'AppShell.vue'), 'utf8')
    expect(shell, 'AppShell 必须 import StaleHint').toContain(
      "import StaleHint from '@/components/StaleHint.vue'",
    )
    expect(shell, 'import 了不等于挂上去了 —— 这里要的是模板里的那个标签').toContain(
      '<StaleHint />',
    )
  })
})
