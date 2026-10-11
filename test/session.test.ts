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
 * 会话与滑动续期的行为测试。
 *
 * 「长期记住访问状态」不能靠把 Cookie 有效期调大来实现 —— 浏览器把它硬夹在
 * 400 天。真正的机制是滑动续期：只要用户还在用，就在剩余寿命过半时用同一份
 * 声明重新签发，把窗口往前推。
 *
 * 这个文件就是为了把那条机制钉死。它用自己签发的 token 来构造「剩余寿命不足
 * 一半」的状态，因为等 200 天显然不现实。
 *
 * 注意耦合：JWT_ISSUER / JWT_AUDIENCE 是从 api/_lib/auth.ts 抄过来的字面量。
 * 这是有意的 —— 如果哪天改了它们却没改这里，测试会立刻失败，那正是我想要的。
 */
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { SignJWT } from 'jose'
import { json, route, type ApiRequest, type ApiResponse } from '../api/_lib/route.ts'

const SECRET = 'b'.repeat(64)
process.env.SESSION_SECRET = SECRET
// 默认 400 天；用它来算出「过半」的阈值
delete process.env.SESSION_TTL_DAYS

const ISSUER = 'shibei-ledger'
const AUDIENCE = 'shibei-owner'
const DAY = 24 * 60 * 60

async function mint(offsetSeconds: number): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({ role: 'owner' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject('owner')
    .setIssuedAt(now)
    .setExpirationTime(now + offsetSeconds)
    .sign(new TextEncoder().encode(SECRET))
}

interface ResState {
  statusCode: number
  headers: Record<string, string>
  body: string
  ended: boolean
}

function fakeRes(): ApiResponse & { state: ResState } {
  const state: ResState = { statusCode: 0, headers: {}, body: '', ended: false }
  return {
    state,
    get statusCode() {
      return state.statusCode
    },
    set statusCode(v: number) {
      state.statusCode = v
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
  } as unknown as ApiResponse & { state: ResState }
}

function reqWithCookie(token: string): ApiRequest {
  return {
    method: 'GET',
    url: '/api/protected',
    headers: { cookie: `sb_session=${token}` },
    socket: { remoteAddress: '127.0.0.1' },
    query: {},
  } as unknown as ApiRequest
}

/** 一个受保护接口：默认 auth: true */
const protectedRoute = route({
  GET: (_req, res) => {
    json(res, 200, { ok: true })
  },
})

// ---------------------------------------------------------------------------

test('刚签发的会话可以访问受保护接口，且不触发续期', async () => {
  const res = fakeRes()
  await protectedRoute(reqWithCookie(await mint(400 * DAY)), res)

  assert.equal(res.state.statusCode, 200)
  assert.equal(res.state.headers['set-cookie'], undefined, '剩余寿命充足时不该重签')
})

test('剩余寿命不足一半时会滑动续期（重新下发 Cookie）', async () => {
  const res = fakeRes()
  // 只剩 1 小时，远低于 400 天的一半
  await protectedRoute(reqWithCookie(await mint(3600)), res)

  assert.equal(res.state.statusCode, 200)
  const cookie = res.state.headers['set-cookie']
  assert.ok(cookie, '过半时必须重新签发')

  // 新 Cookie 仍须保持全部安全属性
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Lax/)
  assert.match(cookie, /Path=\//)
  // 且必须是一个新的、更长寿的 token
  const renewed = cookie.split(';')[0].split('=').slice(1).join('=')
  assert.notEqual(renewed, await mint(3600))
  assert.ok(renewed.split('.').length === 3, '新 Cookie 应当是合法的 JWT')
})

test('已过期的会话被拒，且不下发新 Cookie', async () => {
  const res = fakeRes()
  await protectedRoute(reqWithCookie(await mint(-3600)), res)

  assert.equal(res.state.statusCode, 401)
  assert.equal(JSON.parse(res.state.body).code, 'unauthorized')
  assert.equal(res.state.headers['set-cookie'], undefined, '过期会话不该被续期')
})

test('audience 不匹配的 token 被拒（防跨应用复用）', async () => {
  const now = Math.floor(Date.now() / 1000)
  const foreign = await new SignJWT({ role: 'owner' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(ISSUER)
    .setAudience('some-other-app')
    .setIssuedAt(now)
    .setExpirationTime(now + 400 * DAY)
    .sign(new TextEncoder().encode(SECRET))

  const res = fakeRes()
  await protectedRoute(reqWithCookie(foreign), res)
  assert.equal(res.state.statusCode, 401)
})

test('alg 被换成 none 的 token 被拒（算法混淆）', async () => {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({
      role: 'owner',
      iss: ISSUER,
      aud: AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + 400 * DAY,
    }),
  ).toString('base64url')

  const res = fakeRes()
  await protectedRoute(reqWithCookie(`${header}.${payload}.`), res)
  assert.equal(res.state.statusCode, 401)
})

test('用错误密钥签发的 token 被拒', async () => {
  const now = Math.floor(Date.now() / 1000)
  const forged = await new SignJWT({ role: 'owner' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + 400 * DAY)
    .sign(new TextEncoder().encode('c'.repeat(64)))

  const res = fakeRes()
  await protectedRoute(reqWithCookie(forged), res)
  assert.equal(res.state.statusCode, 401)
})
