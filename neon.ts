import { defineConfig } from '@neon/config/v1'

/**
 * Neon 分支策略。
 *
 * 关于 `auth: false`（这是一个明确的决定，不是遗漏）：
 *   Neon Auth 是一套托管的多用户邮箱注册/登录体系。本项目是「个人自部署」，
 *   设计上就不做账号注册与登录 —— 唯一的门禁是部署者设置的一个访问密钥，
 *   由我们自己的 Serverless 函数用 scrypt 校验并签发 HttpOnly 签名 Cookie
 *   （见 api/_lib/auth.ts）。
 *
 *   两套鉴权并存只会带来困惑：多出一个没人用的用户表、一套没人看的登录页，
 *   以及「到底哪个才是真正的门」这个必须每次解释的问题。
 *
 *   注意：Neon 项目层面可能仍然开着 Neon Auth（neon link 时拉下来的
 *   NEON_AUTH_BASE_URL 就是证据）。本项目不读取那两个变量，所以它不生效；
 *   若要彻底关闭，请在 Neon 控制台里停用。
 */
export default defineConfig({
  auth: false,

  branch: (branch) => {
    // 默认分支（production）：沿用项目默认设置，不做额外覆盖
    if (branch.isDefault) return {}

    // 新建的非默认分支：自动过期，避免遗留分支一直占着免费额度
    if (!branch.exists) return { ttl: '7d' }

    // 已存在的分支：不擅自改动
    return {}
  },
})
