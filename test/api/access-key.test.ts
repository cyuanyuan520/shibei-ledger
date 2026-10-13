// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import { verifyAccessKey } from '../../server/_lib/auth.ts'

/** 未设置的变量统一置空，避免读到真实环境。 */
function configure(plain?: string): void {
  vi.stubEnv('APP_ACCESS_KEY', plain ?? '')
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

  test('长度前后缀不会被当成前缀匹配', async () => {
    configure('access-key-0123456')
    expect(await verifyAccessKey('access-key-01234567')).toBe(false)
    expect(await verifyAccessKey('access-key-012345')).toBe(false)
  })

  test('配置过短或过长时拒绝校验，并给出可诊断的错误码', async () => {
    configure('short')
    await expect(verifyAccessKey('short')).rejects.toMatchObject({ status: 500, code: 'weak_access_key' })

    configure('x'.repeat(513))
    await expect(verifyAccessKey('x')).rejects.toMatchObject({ status: 500, code: 'bad_access_key' })
  })

  test('未配置时提示配置缺失，而不是当作口令错误', async () => {
    configure()
    await expect(verifyAccessKey('anything')).rejects.toMatchObject({ status: 500, code: 'missing_env' })
  })
})
