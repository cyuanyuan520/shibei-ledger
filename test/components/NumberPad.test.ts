// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import NumberPad from '@/components/NumberPad.vue'

const wrappers: VueWrapper[] = []
function pad() {
  const wrapper = mount(NumberPad)
  wrappers.push(wrapper)
  return wrapper
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.useRealTimers()
})

describe('数字键盘触摸', () => {
  test('快速重复按同一数字仍产生两次输入，不吞第二次操作', async () => {
    const wrapper = pad()
    const key = wrapper.findAll('button')[0]!
    await key.trigger('click')
    await key.trigger('click')
    expect(wrapper.emitted('input')).toEqual([['1'], ['1']])
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['touch-pan-x', 'touch-pan-y']))
  })

  test('短按退格在抬手时取消长按计时，只删除一位', async () => {
    const wrapper = pad()
    const backspace = wrapper.find('[aria-label="退格，长按清空"]')
    await backspace.trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(100)
    await backspace.trigger('pointerup')
    await backspace.trigger('click')
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.emitted('input')).toEqual([['__backspace__']])
  })

  test('长按清空后，抬手的click不重复删除', async () => {
    const wrapper = pad()
    const backspace = wrapper.find('[aria-label="退格，长按清空"]')
    await backspace.trigger('pointerdown')
    await vi.advanceTimersByTimeAsync(500)
    expect(wrapper.emitted('input')).toEqual([['__clear__']])
    await backspace.trigger('pointerup')
    await backspace.trigger('click')
    expect(wrapper.emitted('input')).toEqual([['__clear__']])
  })

  test('触摸取消或组件卸载不会继续触发清空', async () => {
    const wrapper = pad()
    const backspace = wrapper.find('[aria-label="退格，长按清空"]')
    await backspace.trigger('pointerdown')
    await backspace.trigger('pointercancel')
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.emitted('input')).toBeUndefined()
    await backspace.trigger('pointerdown')
    wrapper.unmount()
    wrappers.pop()
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.emitted('input')).toBeUndefined()
  })
})
