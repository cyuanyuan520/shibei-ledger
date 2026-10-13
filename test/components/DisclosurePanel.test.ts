// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'
import { mount } from '@vue/test-utils'
import DisclosurePanel from '@/components/DisclosurePanel.vue'

describe('DisclosurePanel', () => {
  test('收起时保留内容以连续插值，但不暴露焦点或读屏内容', async () => {
    const wrapper = mount(DisclosurePanel, { props: { open: false },
      slots: { default: '<button>查看记录</button>' } })
    expect(wrapper.find('button').exists()).toBe(true)
    expect(wrapper.attributes('inert')).toBeDefined()
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    const button = wrapper.find('button').element
    await wrapper.setProps({ open: true })
    expect(wrapper.attributes('inert')).toBeUndefined()
    expect(wrapper.attributes('data-open')).toBe('true')
    expect(wrapper.find('button').element).toBe(button)
    wrapper.unmount()
  })

  test('快速反向切换保留同一节点且最终状态准确', async () => {
    const wrapper = mount(DisclosurePanel, { props: { open: false },
      slots: { default: '<input value="未保存输入" />' } })
    const input = wrapper.find('input').element
    await wrapper.setProps({ open: true })
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(wrapper.find('input').element).toBe(input)
    expect(wrapper.attributes('aria-hidden')).toBe('false')
    expect(wrapper.attributes('inert')).toBeUndefined()
    wrapper.unmount()
  })
})
