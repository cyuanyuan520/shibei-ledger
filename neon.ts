import { defineConfig } from '@neon/config/v1'

/** 使用应用访问密钥鉴权，不启用 Neon Auth；非默认新分支设置过期时间。 */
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
