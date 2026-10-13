// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { verifyAccessKey } from '../../api/_lib/auth.ts'


/** scrypt 的 promise 封装，保留 N、r、p 参数。 */
function scrypt(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, {
      N: 16384,
      r: 8,
      p: 1,
      maxmem: 128 * 1024 * 1024,
    }, (err, derived) => {
      if (err) reject(err)
      else resolve(derived)
    })
  })
}

/** 按旧版格式生成 scrypt 哈希，用于验证升级兼容。 */
async function legacyHash(key: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = await scrypt(key.normalize('NFKC'), salt, 32)
  return ['scrypt', 16384, 8, 1, salt.toString('base64url'), derived.toString('base64url')].join(':')
}

/** 未设置的变量统一置空，避免读到真实环境。 */
function configure(plain?: string, hash?: string): void {
  vi.stubEnv('APP_ACCESS_KEY', plain ?? '')
  vi.stubEnv('APP_ACCESS_KEY_HASH', hash ?? '')
}

afterEach(() => vi.unstubAllEnvs())

describe('访问密钥校验', () => {
  test('明文配置下，正确的密钥通过，错误的密钥不通过', async () => {
    configure('correct-horse-battery')
    expect(await verifyAccessKey('correct-horse-battery')).toBe(true)
    expect(await verifyAccessKey('correct-horse-batterz')).toBe(false)
    expect(await verifyAccessKey('')).toBe(false)
  })

  test('按 NFKC 归一化比较，全角输入与半角配置等价', async () => {
    configure('ACCESS-KEY-0123456')
    expect(await verifyAccessKey('ＡＣＣＥＳＳ－ＫＥＹ－０１２３４５６')).toBe(true)
  })

  test('明文过短或过长时拒绝启动校验，并给出可诊断的错误码', async () => {
    configure('short')
    await expect(verifyAccessKey('short')).rejects.toMatchObject({ status: 500, code: 'weak_access_key' })

    configure('x'.repeat(513))
    await expect(verifyAccessKey('x')).rejects.toMatchObject({ status: 500, code: 'bad_access_key' })
  })

  test('明文与旧哈希都未配置时提示配置缺失', async () => {
    configure()
    await expect(verifyAccessKey('anything')).rejects.toMatchObject({ status: 500, code: 'missing_env' })
  })

  test('未设置明文时兼容旧版 scrypt 哈希', async () => {
    const stored = await legacyHash('legacy-access-key-01')
    configure(undefined, stored)
    expect(await verifyAccessKey('legacy-access-key-01')).toBe(true)
    expect(await verifyAccessKey('legacy-access-key-02')).toBe(false)
  })

  test('明文优先：同时配置时，旧哈希对应的口令立即失效', async () => {
    const stored = await legacyHash('legacy-access-key-01')
    configure('plain-access-key-01', stored)
    expect(await verifyAccessKey('plain-access-key-01')).toBe(true)
    expect(await verifyAccessKey('legacy-access-key-01')).toBe(false)
  })

  test('旧哈希损坏时报配置错误，而不是当作口令错误', async () => {
    configure(undefined, 'scrypt:16384:8:1:not-a-hash')
    await expect(verifyAccessKey('anything')).rejects.toMatchObject({ status: 500, code: 'bad_key_hash' })
  })
})
