// @vitest-environment node
//
// 显式声明 node 环境。
//   这个文件只用 node: 内建模块（fs / path / assert），没有 DOM 需求，
//   而 vitest.config.ts 的全局 environment 是 happy-dom。
//   现在的 vitest 版本在 happy-dom 下仍然解析 node: 内建模块，所以不加也能过 ——
//   但那是依赖一个没被承诺的行为：一次小版本升级就可能让这四个文件在 import 阶段报
//   「No such built-in module: node:」，而症状是测试数量悄悄变少而不是变红。
//   一行 pragma 换掉这个不确定性。

/**
 * 更新用 schema 的守卫测试。
 *
 * 这个文件只立一条规矩：任何更新 schema 对空对象都必须解析成空对象。
 *
 * 为什么值得单开一个文件：Zod v4 的 .partial() 只在外层套 optional，
 * 字段缺席时内层 .default() 仍会求值并注入值。而更新处理函数普遍写成
 * 「非 undefined 即写入」，两者一叠加就是静默的数据损坏 ——
 * PATCH { name: '现金2' } 会把初始余额清成 0、备注抹成空串，响应还是 200。
 *
 * 这类 bug 靠读代码很难发现（每一边单独看都是对的），靠集成测试也容易侥幸通过
 * （断言恰好没覆盖被抹掉的字段）。所以把它钉成一条与具体字段无关的不变量。
 */
import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  accountCreateSchema,
  accountUpdateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  transactionCreateSchema,
  transactionUpdateSchema,
} from '../server/_lib/validators.ts'

const UPDATE_SCHEMAS = {
  accountUpdateSchema,
  categoryUpdateSchema,
  transactionUpdateSchema,
} as const

test('更新 schema 对空对象必须解析为空对象（不得注入任何默认值）', () => {
  for (const [label, schema] of Object.entries(UPDATE_SCHEMAS)) {
    const parsed = schema.parse({})
    assert.deepEqual(
      parsed,
      {},
      `${label} 泄漏了默认值：${JSON.stringify(parsed)}。` +
        `更新 schema 绝不能从带 .default() 的 schema 派生 —— 那会在用户只想改一个字段时，` +
        `把其余字段静默覆写成默认值。请显式书写字段并逐个 .optional()。`,
    )
  }
})

test('更新 schema 只保留传入的字段', () => {
  assert.deepEqual(accountUpdateSchema.parse({ name: '现金2' }), { name: '现金2' })
  assert.deepEqual(accountUpdateSchema.parse({ name: '现金3' }), { name: '现金3' })
  assert.deepEqual(accountUpdateSchema.parse({ balanceCents: 5000 }), { balanceCents: 5000 })
  assert.deepEqual(transactionUpdateSchema.parse({ amountCents: 100 }), { amountCents: 100 })
  assert.deepEqual(transactionUpdateSchema.parse({ note: '买菜' }), { note: '买菜' })
})

test('新建 schema 应当带上默认值（与更新 schema 的区别就是这条）', () => {
  const account = accountCreateSchema.parse({ name: '测试', kind: 'cash' })
  assert.equal(account.icon, 'Wallet')
  assert.equal(account.initialBalanceCents, 0)
  assert.equal(account.includeInNetWorth, true)
  assert.equal(accountCreateSchema.parse({ name: '测试', kind: 'cash', balanceCents: 1200 }).balanceCents, 1200)

  const txn = transactionCreateSchema.parse({
    kind: 'expense',
    amountCents: 100,
    occurredOn: '2026-10-11',
  })
  assert.equal(txn.note, '')

  const category = categoryCreateSchema.parse({ name: '测试', kind: 'expense' })
  assert.equal(category.sortOrder, 0)
})
