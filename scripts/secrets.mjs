/** 生成随机或指定访问密钥的 scrypt 哈希，冒号分隔避免环境变量展开。 */
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)

const N = 16384
const R = 8
const P = 1
const KEYLEN = 32

/** 与 api/_lib/auth.ts 的校验端保持一致：NFKC 归一化，避免全角/半角之惑 */
function normalize(value) {
  return value.normalize('NFKC')
}

async function hashKey(key) {
  const salt = randomBytes(16)
  const derived = await scrypt(normalize(key), salt, KEYLEN, {
    N,
    r: R,
    p: P,
    maxmem: Math.max(64 * 1024 * 1024, 256 * N * R),
  })
  return ['scrypt', N, R, P, salt.toString('base64url'), derived.toString('base64url')].join(':')
}

/** 去掉容易看错与难以输入的字符（0/O、1/l/I），便于手抄到手机上 */
function humanReadableSecret(bytes = 24) {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const buffer = randomBytes(bytes)
  let out = ''
  for (const byte of buffer) out += alphabet[byte % alphabet.length]
  return out
}

const input = process.argv[2]

if (input) {
  if (input.trim().length < 8) {
    console.error('口令太短了。建议至少 12 位，或直接运行 `npm run secrets` 生成一个强密钥。')
    process.exit(1)
  }
  const hash = await hashKey(input)
  console.log('')
  console.log('把你设置的口令写入环境变量：')
  console.log('')
  console.log(`APP_ACCESS_KEY_HASH="${hash}"`)
  console.log('')
} else {
  const key = humanReadableSecret()
  const hash = await hashKey(key)
  const sessionSecret = randomBytes(32).toString('hex')

  console.log('')
  console.log('══════════════════════════════════════════════════════════════')
  console.log('  访问密钥（只显示这一次，请立刻保存到密码管理器）')
  console.log('══════════════════════════════════════════════════════════════')
  console.log('')
  console.log(`  ${key}`)
  console.log('')
  console.log('──────────────────────────────────────────────────────────────')
  console.log('  把下面两行写入 .env.local（本地）与 Vercel 环境变量（线上）')
  console.log('──────────────────────────────────────────────────────────────')
  console.log('')
  console.log(`APP_ACCESS_KEY_HASH="${hash}"`)
  console.log('')
  console.log(`SESSION_SECRET="${sessionSecret}"`)
  console.log('')
  console.log('──────────────────────────────────────────────────────────────')
  console.log('  注意：密钥本身不要写进任何文件。上面两行是哈希与签名密钥，')
  console.log('  它们泄露也无法还原出密钥；而密钥一旦丢失，数据无法解密找回。')
  console.log('──────────────────────────────────────────────────────────────')
  console.log('')
}
