/**
 * 鉴权与部署的端到端契约测试。
 *
 * 与 route.test.ts 的分工：
 *   route.test.ts        —— 纯单元测试，不需要服务器，npm test 默认跑
 *   auth.integration.mjs —— 打真实 HTTP + 真实数据库，需要先把服务跑起来
 *
 * 跑法：
 *   1. 另开一个终端跑 npm run dev
 *   2. APP_ACCESS_KEY=<你的密钥> node --test test/auth.integration.mjs
 *
 * 没有设 APP_ACCESS_KEY 时全部用例自动 skip，所以 npm test 在任何环境下都能过。
 * 频率限制用例会把你当前 IP 封 10 分钟，因此默认跳过，
 * 需要时用 RUN_RATE_LIMIT_TEST=1 显式开启。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173'
const ACCESS_KEY = process.env.APP_ACCESS_KEY ?? ''
const RUN_RATE_LIMIT = process.env.RUN_RATE_LIMIT_TEST === '1'

/** 没给密钥就整体跳过，而不是失败 */
const skip = ACCESS_KEY === '' ? '未设置 APP_ACCESS_KEY，跳过端到端测试' : false

async function login(key) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key }),
  })
  const setCookie = res.headers.getSetCookie()[0] ?? ''
  const token = setCookie.split(';')[0].split('=').slice(1).join('=')
  return { res, token, setCookie }
}

test('service reachable', { skip }, async () => {
  const res = await fetch(`${BASE}/api/auth/session`)
  assert.equal(res.status, 200)
})

test('health 报告部署就绪', { skip }, async () => {
  const body = await (await fetch(`${BASE}/api/health`)).json()
  assert.equal(body.ready, true, `自检未就绪: ${JSON.stringify(body)}`)
  assert.equal(body.database, 'ok')
  assert.deepEqual(body.missingEnvVars, [])
})

test('未登录时会话为 false', { skip }, async () => {
  const body = await (await fetch(`${BASE}/api/auth/session`)).json()
  assert.equal(body.authenticated, false)
})

test('错误密钥返回 401 invalid_key', { skip }, async () => {
  const { res } = await login('definitely-not-the-right-key-0000')
  assert.equal(res.status, 401)
  assert.equal((await res.json()).code, 'invalid_key')
})

test('空密钥返回 400（不消耗 scrypt 算力）', { skip }, async () => {
  const { res } = await login('')
  assert.equal(res.status, 400)
})

test('正确密钥签发带 HttpOnly + SameSite 的 Cookie', { skip }, async () => {
  const { res, token, setCookie } = await login(ACCESS_KEY)
  assert.equal(res.status, 200)
  assert.ok(token.length > 40, 'Cookie 里没有拿到 JWT')
  assert.match(setCookie, /HttpOnly/i)
  assert.match(setCookie, /SameSite=Lax/i)
  // 本地 http 开发必须降级，否则浏览器会直接丢掉这个 Cookie
  if (BASE.startsWith('http://')) {
    assert.equal(/;\s*Secure/i.test(setCookie), false, '本地 http 不该带 Secure')
  }
})

test('Cookie 让会话保持有效（「记住访问状态」）', { skip }, async () => {
  const { token } = await login(ACCESS_KEY)
  const body = await (
    await fetch(`${BASE}/api/auth/session`, { headers: { cookie: `sb_session=${token}` } })
  ).json()
  assert.equal(body.authenticated, true)
})

test('篡改签名的 Cookie 被拒', { skip }, async () => {
  const { token } = await login(ACCESS_KEY)
  const tampered = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`
  const body = await (
    await fetch(`${BASE}/api/auth/session`, {
      headers: { cookie: `sb_session=${tampered}` },
    })
  ).json()
  assert.equal(body.authenticated, false)
})

test('异源 POST 被拒（403）', { skip }, async () => {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ key: ACCESS_KEY }),
  })
  assert.equal(res.status, 403)
})

test('已声明方法之外的请求返回 405', { skip }, async () => {
  const res = await fetch(`${BASE}/api/auth/login`)
  assert.equal(res.status, 405)
  assert.ok(res.headers.get('allow'))
})

test('登出后会话失效', { skip }, async () => {
  const { token } = await login(ACCESS_KEY)
  const out = await fetch(`${BASE}/api/auth/logout`, {
    method: 'POST',
    headers: { cookie: `sb_session=${token}` },
  })
  assert.equal(out.status, 200)

  // 清 Cookie 后重问一次
  const body = await (
    await fetch(`${BASE}/api/auth/session`, {
      headers: { cookie: (out.headers.getSetCookie()[0] ?? '').split(';')[0] },
    })
  ).json()
  assert.equal(body.authenticated, false)
})

test('连续失败触发 429', { skip: skip || (RUN_RATE_LIMIT ? false : '需要 RUN_RATE_LIMIT_TEST=1（会封当前 IP 10 分钟）') }, async () => {
  let last = 0
  for (let i = 0; i < 10; i += 1) {
    const { res } = await login(`wrong-${i}-wrong-${i}`)
    last = res.status
  }
  assert.equal(last, 429)
})
