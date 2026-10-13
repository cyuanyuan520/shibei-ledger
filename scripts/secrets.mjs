/** 生成随机的访问密钥与会话签名密钥，复制到环境变量即可。 */
import { randomBytes } from 'node:crypto'

const MIN_LENGTH = 16

/** 去掉容易看错与难输入的字符（0/O、1/l/I），也避开会被 dotenv 展开的 $ */
function humanReadableSecret(bytes = 32) {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const buffer = randomBytes(bytes)
  let out = ''
  for (const byte of buffer) out += alphabet[byte % alphabet.length]
  return out
}

const provided = process.argv[2]?.trim()

if (provided !== undefined && provided !== '' && provided.length < MIN_LENGTH) {
  console.error(`访问密钥太短，至少 ${MIN_LENGTH} 位；不传参数则生成随机密钥。`)
  process.exit(1)
}

const key = provided || humanReadableSecret()
const sessionSecret = randomBytes(32).toString('hex')

console.log('')
console.log(`APP_ACCESS_KEY="${key}"`)
console.log('')
console.log(`SESSION_SECRET="${sessionSecret}"`)
console.log('')
console.log('把这两行写入 .env.local（本地）与部署平台的环境变量（线上）。')
console.log('APP_ACCESS_KEY 是登录时输入的访问密钥，明文保存在环境变量里，请用密码管理器另存一份。')
console.log('')
