/**
 * POST /api/auth/login — 提交访问密钥，换取会话 Cookie。
 *
 * 这个接口是整台服务器唯一的入口，所以它同时也是最该被怀疑的一个。
 * 防线按成本从低到高排列：
 *   1. 同源校验（route() 默认开启，挡掉跨站发起）
 *   2. 频率限制（抬高在线猜测成本）
 *   3. scrypt 派生（每次尝试约 50–150ms，在线爆破从「每秒几千次」降到「每秒个位数」）
 *
 * `auth: false` 是必需的：登录接口本身就是要建立会话，不能要求已有会话。
 */
import { z } from 'zod'
import { issueSessionToken, setSessionCookie, verifyAccessKey } from '../_lib/auth.ts'
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_lib/rate-limit.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'

const bodySchema = z.object({
  key: z.string().min(1, '请输入访问密钥').max(512, '访问密钥过长'),
})

export default route(
  {
    POST: async (req, res) => {
      assertLoginAllowed(req)

      const { key } = parseBody(req, bodySchema)

      // 配置错误（哈希格式不对/变量缺失）会在这里抛出 500，且不计入失败次数：
      // 部署者不该因为自己配错了就被锁在门外。
      const ok = await verifyAccessKey(key)

      if (!ok) {
        recordLoginFailure(req)
        throw new ApiError(401, '访问密钥不正确', 'invalid_key')
      }

      recordLoginSuccess(req)
      const { token, maxAge } = await issueSessionToken()
      setSessionCookie(req, res, token, maxAge)

      json(res, 200, { authenticated: true, expiresInSeconds: maxAge })
    },
  },
  { auth: false },
)
