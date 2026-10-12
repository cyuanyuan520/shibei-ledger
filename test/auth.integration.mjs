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
 *
 * ★ 构造「篡改过的 cookie」时不要换**最后一个字符**。
 *
 * base64 是 3 字节编 4 个字符，字节数不被 3 整除时末位字符的低位是
 * **不参与解码**的 —— 换掉它，解出来的字节一模一样。
 * 实测：32 字节的 HS256 签名编成 43 个字符，把末位换成另一个字符后，
 * 约 **5.7%**（≈ 1/16）的情况下解码结果**完全相同**。
 *
 * 于是「篡改签名的 Cookie 被拒」这条用例会以约 6% 的概率变红，
 * 而它测的那件事（签名校验）一直是好的。
 *
 * 一条偶尔会红的测试比没有测试更糟：**它会训练人忽略红色。**
 * 所以下面只改**第一个**字符 —— 首字符的 6 个位全部有意义。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173'
const ACCESS_KEY = process.env.APP_ACCESS_KEY ?? ''
const RUN_RATE_LIMIT = process.env.RUN_RATE_LIMIT_TEST === '1'

/** 没给密钥就整体跳过，而不是失败 */
const skip = ACCESS_KEY === '' ? '未设置 APP_ACCESS_KEY，跳过端到端测试' : false

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/**
 * 把 base64url 串里第 index 个字符换成另一个字符。
 *
 * ★ 默认只改**第一个**字符，因为首字符的 6 个位全部参与解码 ——
 * 更换它一定会改变解码后的字节。换成末位则不保证，见文件头。
 */
function tamperAt(part, index = 0) {
  const at = B64.indexOf(part[index])
  assert.ok(at >= 0, `不是 base64url 字符：${part[index]}`)
  const swapped = B64[(at + 1) % B64.length]
  assert.notEqual(swapped, part[index], '换出来的必须真的是另一个字符')
  return part.slice(0, index) + swapped + part.slice(index + 1)
}

/** 把三段重新拼成一个 token */
function rejoin(header, payload, signature) {
  return `${header}.${payload}.${signature}`
}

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
  const parts = token.split('.')
  assert.equal(parts.length, 3, 'token 应当是 header.payload.signature 三段')
  const [header, payload, signature] = parts

  /*
   * 改第 0 和第 1 个字符 —— 它们的 6 个位全部参与解码，一定会变。
   *
   * 为什么不用「改最后一个字符」：见文件头。那个写法约 6% 的概率
   * 根本没改到任何字节，于是这条用例随机变红，而它测的东西一直是好的。
   */
  for (const index of [0, 1]) {
    const tampered = rejoin(header, payload, tamperAt(signature, index))
    assert.notEqual(tampered, token, '得真的换掉一个字符')

    const body = await (
      await fetch(`${BASE}/api/auth/session`, {
        headers: { cookie: `sb_session=${tampered}` },
      })
    ).json()

    assert.equal(body.authenticated, false, `改签名第 ${index} 个字符后应当被拒`)
  }
})

/**
 * 载荷才是装着声明的那一段（sub、iat、exp）—— 改它才是真正有意义的攻击。
 *
 * ★ 篡改后必须是**合法 JSON**，否则这条用例是空的。
 *
 * 第一版我把载荷的第一个字符（`{`）改掉了。反向验证时把签名校验
 * 拆成「只看长度」—— 篡改签名那条如期变红，**而这条竟然是绿的**：
 * 载荷解析失败，一个根本不验签名的实现也会拒绝它。
 * 它通过的理由与我声称的完全无关。
 *
 * 所以现在只改 `exp` 的**最后一位数字**：JSON 依旧合法、字节长度不变、
 * base64 长度不变、签名段看着完好无损 —— 唯一变的是「内容与签名不符」。
 * 这正是签名要盖住的东西。
 */
test('篡改载荷的 Cookie 被拒', { skip }, async () => {
  const { token } = await login(ACCESS_KEY)
  const [header, payload, signature] = token.split('.')

  const text = Buffer.from(payload, 'base64url').toString('utf8')
  const bumped = text.replace(/("exp":\s*\d*)(\d)/, (_m, head, last) => `${head}${(Number(last) + 1) % 10}`)

  assert.notEqual(bumped, text, '得真的改到 exp 的某一位')
  assert.equal(bumped.length, text.length, '长度必须不变，否则测的就不是「签名盖没盖住内容」')

  const forged = Buffer.from(bumped, 'utf8').toString('base64url')
  assert.equal(forged.length, payload.length, 'base64 长度也应不变')

  const tampered = rejoin(header, forged, signature)
  assert.notEqual(tampered, token)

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
