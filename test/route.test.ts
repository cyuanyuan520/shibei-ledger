// @vitest-environment node
//
// ★ 显式声明 node 环境。
//   这个文件只用 node: 内建模块（fs / path / assert），没有 DOM 需求，
//   而 vitest.config.ts 的全局 environment 是 happy-dom。
//   现在的 vitest 版本在 happy-dom 下仍然解析 node: 内建模块，所以不加也能过 ——
//   但那是**依赖一个没被承诺的行为**：一次小版本升级就可能让这四个文件在 import 阶段报
//   「No such built-in module: node:」，而症状是测试数量悄悄变少而不是变红。
//   一行 pragma 换掉这个不确定性。

/**
 * route() 的行为契约测试。
 *
 * 这是全项目最该被钉死的一个抽象：它决定了「路由不存在时返回什么」、
 * 「忘记写鉴权时会发生什么」、「跨站请求能不能进来」。Phase 2 会往它上面
 * 挂十几个数据接口，所以这些断言就是那些接口的安全网。
 *
 * 跑法：npm test（Node 原生类型剥离，无需任何测试框架或构建步骤）
 */
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { ApiError, json, route, type ApiRequest, type ApiResponse } from '../api/_lib/route.ts'

interface ResState {
  statusCode: number
  headers: Record<string, string>
  body: string
  ended: boolean
}

function fakeRes(): ApiResponse & { state: ResState } {
  const state: ResState = { statusCode: 0, headers: {}, body: '', ended: false }
  const res = {
    state,
    get statusCode() {
      return state.statusCode
    },
    set statusCode(value: number) {
      state.statusCode = value
    },
    get headersSent() {
      return false
    },
    get writableEnded() {
      return state.ended
    },
    setHeader(name: string, value: unknown) {
      state.headers[name.toLowerCase()] = String(value)
    },
    end(chunk?: unknown) {
      state.ended = true
      if (chunk !== undefined) state.body += String(chunk)
    },
  }
  return res as unknown as ApiResponse & { state: ResState }
}

function fakeReq(init: {
  method?: string
  headers?: Record<string, string>
  body?: unknown
  cookies?: Record<string, string>
} = {}): ApiRequest {
  return {
    method: init.method ?? 'GET',
    url: '/api/test',
    headers: init.headers ?? {},
    body: init.body,
    cookies: init.cookies,
    socket: { remoteAddress: '127.0.0.1' },
    query: {},
  } as unknown as ApiRequest
}

function parsed(res: ApiResponse & { state: ResState }): { error?: string; code?: string } {
  return JSON.parse(res.state.body) as { error?: string; code?: string }
}

// ---------------------------------------------------------------------------

test('未声明的方法返回 405，并带上 Allow 头', async () => {
  const handler = route({ POST: () => {} }, { auth: false })
  const res = fakeRes()

  await handler(fakeReq({ method: 'GET' }), res)

  assert.equal(res.state.statusCode, 405)
  assert.equal(res.state.headers.allow, 'POST')
  assert.equal(parsed(res).code, 'method_not_allowed')
})

test('鉴权默认为开启：没有会话时返回 401', async () => {
  // 这条断言是防「忘记写鉴权」的护栏。它失败意味着有人把默认值改成了放行，
  // 那会让 Phase 2 所有忘记标注的数据接口变成公开接口。
  const handler = route({ GET: () => {} })
  const res = fakeRes()

  await handler(fakeReq(), res)

  assert.equal(res.state.statusCode, 401)
  assert.equal(parsed(res).code, 'unauthorized')
})

test('显式 auth: false 才放行匿名请求', async () => {
  let reached = false
  const handler = route(
    {
      GET: () => {
        reached = true
      },
    },
    { auth: false },
  )
  const res = fakeRes()

  await handler(fakeReq(), res)

  assert.equal(reached, true)
  assert.equal(res.state.statusCode, 0)
})

test('异源 Origin 被拒（403）', async () => {
  let reached = false
  const handler = route(
    {
      POST: () => {
        reached = true
      },
    },
    { auth: false },
  )
  const res = fakeRes()

  await handler(
    fakeReq({ method: 'POST', headers: { origin: 'https://evil.example', host: 'ledger.example' } }),
    res,
  )

  assert.equal(res.state.statusCode, 403)
  assert.equal(parsed(res).code, 'bad_origin')
  assert.equal(reached, false)
})

test('没有 Origin 头的请求放行（curl 等非浏览器客户端）', async () => {
  let reached = false
  const handler = route(
    {
      GET: () => {
        reached = true
      },
    },
    { auth: false },
  )
  const res = fakeRes()

  await handler(fakeReq({ headers: { host: 'ledger.example' } }), res)

  assert.equal(reached, true)
})

test('Origin 存在但形状不可用时 fail-closed，而不是当成不存在', async () => {
  const handler = route({ GET: () => {} }, { auth: false })
  const res = fakeRes()

  await handler(fakeReq({ headers: { origin: 'not-a-url', host: 'ledger.example' } }), res)

  assert.equal(res.state.statusCode, 403)
})

test('同源 Origin 放行（含 x-forwarded-host 场景）', async () => {
  let reached = false
  const handler = route(
    {
      POST: () => {
        reached = true
      },
    },
    { auth: false },
  )
  const res = fakeRes()

  await handler(
    fakeReq({
      method: 'POST',
      headers: {
        origin: 'https://ledger.example',
        host: 'internal:3000',
        'x-forwarded-host': 'ledger.example',
      },
    }),
    res,
  )

  assert.equal(reached, true)
})

test('ApiError 被翻译成状态码与 code，业务消息原样透传', async () => {
  const handler = route(
    {
      GET: () => {
        throw new ApiError(400, '请求体: 参数不合法', 'invalid_input')
      },
    },
    { auth: false },
  )
  const res = fakeRes()

  await handler(fakeReq(), res)

  assert.equal(res.state.statusCode, 400)
  assert.equal(parsed(res).error, '请求体: 参数不合法')
  assert.equal(parsed(res).code, 'invalid_input')
})

test('未预期异常不泄漏内部信息，只返回笼统的 500', async () => {
  const handler = route(
    {
      GET: () => {
        throw new Error('数据库密码是 hunter2')
      },
    },
    { auth: false },
  )
  const res = fakeRes()

  await handler(fakeReq(), res)

  assert.equal(res.state.statusCode, 500)
  assert.equal(parsed(res).code, 'internal_error')
  assert.equal(res.state.body.includes('hunter2'), false)
  assert.equal(res.state.body.includes('数据库密码'), false)
})

test('所有 JSON 响应都带 no-store（账目绝不能被中间层缓存）', async () => {
  const res = fakeRes()
  await route(
    {
      GET: (_req, response) => {
        json(response, 200, { ok: true })
      },
    },
    { auth: false },
  )(fakeReq(), res)

  assert.equal(res.state.statusCode, 200)
  assert.match(res.state.headers['cache-control'] ?? '', /no-store/)
})
