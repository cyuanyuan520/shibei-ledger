# 拾贝记账

面向个人的自部署记账 PWA，采用纸质小票风格界面。无需注册账号，使用单一访问密钥登录，所有账目数据保存在用户自己的 PostgreSQL 数据库中。

<p>
  <img src="./docs/screenshots/overview.png" alt="概览页" width="280" />
  &nbsp;&nbsp;
  <img src="./docs/screenshots/stats.png" alt="统计页" width="280" />
</p>

## 功能特性

- **日常记账**：支持支出、收入与转账，提供两级分类和多账户管理，账户余额随流水自动更新。
- **预算与周期账**：支持月度总预算与一级支出分类预算（超支仅提示，不限制记账）；支持按天、周、月、年设置周期规则，由定时任务每日自动补记。
- **统计与导出**：概览页展示月度收支、结余与预算进度；统计页提供分类占比、同期对比、近 6/12 个月趋势与消费习惯分析；支持全量 JSON 备份与 CSV 流水导出。
- **离线使用**：支持安装至手机主屏幕，首次联网同步后可在离线状态下查看、新增、修改和删除账目，恢复网络后自动同步。
- **截屏自动记账**：提供 `/api/transactions/ocr` 接口，可配合 iOS 快捷指令提取微信或支付宝账单截屏文字，交由大模型解析后自动入账。

当前定位为单人自用，暂不支持多币种、深色模式、账单导入、标签及全文搜索。

## 部署指南

部署前需准备 **Node.js 20.19+**，以及 **Neon**（PostgreSQL）、**Vercel** 和[智谱开放平台](https://open.bigmodel.cn)账号（如需改用其他大模型服务，见「自定义模型」）。

### 1. 获取代码并配置环境变量

```bash
git clone https://github.com/cyuanyuan520/shibei-ledger.git
cd shibei-ledger
npm install
cp .env.example .env.local
```

编辑 `.env.local`，配置以下 6 个必填环境变量（后续在 Vercel 中使用相同配置）：

| 变量 | 说明 |
|---|---|
| `DATABASE_URL` | Neon 带 `-pooler` 的连接地址，保留 `sslmode=require`，供应用运行时读写 |
| `DATABASE_URL_UNPOOLED` | Neon 不带 `-pooler` 的直连地址，保留 `sslmode=require`，供数据库迁移使用 |
| `APP_ACCESS_KEY` | 登录时使用的访问密钥，长度至少 16 位 |
| `SESSION_SECRET` | 会话签名密钥，长度至少 32 位，不可与 `APP_ACCESS_KEY` 相同 |
| `CRON_SECRET` | 定时任务校验密钥，长度至少 16 位，不可与 `APP_ACCESS_KEY` 相同；未配置时周期账每日补记将失败 |
| `AI_API_KEY` | 模型服务的 API Key，用于截屏自动记账；默认使用智谱开放平台（需完成实名认证后创建），兼容旧名称 `ZHIPU_API_KEY` |

可运行 `npm run secrets` 生成随机的 `APP_ACCESS_KEY` 与 `SESSION_SECRET`。另提供可选变量 `SESSION_TTL_DAYS`，用于设置登录会话有效天数，默认及上限均为 400 天。

### 2. 初始化数据库

```bash
npm run db:setup
```

该命令会创建数据表并写入预置分类与常用账户。重复执行时仅补齐缺失的预置项，不会覆盖已修改的名称、归档状态或初始余额。

### 3. 部署到 Vercel

将仓库 fork 至个人账号后，在 Vercel 中导入项目并配置上述环境变量即可完成部署。

- **区域选择**：`vercel.json` 默认将函数部署在新加坡区域（`sin1`），建议将 Neon 数据库建在同一区域以减少跨区延迟。如需更换区域，请同步修改 Neon 区域与 `vercel.json` 中的 `regions`。
- **定时任务**：`vercel.json` 已配置每日北京时间凌晨 1:00（UTC 17:00）调用 `GET /api/cron`，用于补记到期的周期账目。只要在 Vercel 中配置了 `CRON_SECRET` 即可自动生效；新建或修改周期规则时也会立即补记一次。

部署完成后，访问站点并输入 `APP_ACCESS_KEY` 即可登录，并可将应用安装到手机主屏幕：

- **iOS**：使用 Safari 打开页面，点击分享按钮并选择「添加到主屏幕」。
- **Android**：使用 Chrome 打开页面，点击浏览器菜单并选择「安装应用」。

## 截屏自动记账

该功能通过 `POST /api/transactions/ocr` 将截屏识别出的账单文本解析为结构化记录并写入数据库。配置好 `AI_API_KEY` 后，默认调用智谱 `glm-4.7-flash`（异常时自动回退至 `glm-4.5-flash`）。

### iOS 快捷指令配置

1. **截屏**：建议截取微信或支付宝的单笔账单详情页，以保留完整的金额、时间、商户与付款方式信息。
2. **从图像中提取文本**：提取截屏中的原始文字。
3. **获取 URL 内容**：向 `https://<你的域名>/api/transactions/ocr` 发送 `POST` 请求，请求头添加 `X-Api-Key: <APP_ACCESS_KEY>`（也支持 `Authorization: Bearer <APP_ACCESS_KEY>`）和 `Content-Type: application/json`，请求体选择 JSON，传入 `ocrText`（设为「图像中的文本」）以及可选布尔字段 `dryRun`（正式记账填 `False`）。
4. **获取词典值并显示通知**：在「URL 的内容」中获取 `summary` 的值，并通过「显示通知」展示。入账成功时返回记账摘要，接口异常时返回错误说明。

<p>
  <img src="./docs/screenshots/shortcut-1.jpg" alt="快捷指令配置示例（截屏与请求部分）" width="280" />
  <br />
  <img src="./docs/screenshots/shortcut-2.png" alt="快捷指令配置示例（解析响应与通知部分）" width="280" />
</p>

配置前可通过 `curl` 验证接口是否正常；在请求体中加入 `"dryRun": true` 可仅返回解析结果而不写入数据库：

```bash
curl -X POST https://<你的域名>/api/transactions/ocr \
  -H "Authorization: Bearer <APP_ACCESS_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"ocrText": "美团外卖 支出 28.50 招商银行储蓄卡", "dryRun": true}'
```

### 自定义模型

截屏自动记账同时支持任意 OpenAI 兼容或 Anthropic 兼容的大模型服务。如需切换默认智谱模型，可配置以下环境变量：

| 变量 | 说明 |
|---|---|
| `AI_API_URL` | 完整接口地址，默认使用智谱 `https://open.bigmodel.cn/api/paas/v4/chat/completions`；更换服务时需填写完整路径（`.../chat/completions` 或 `.../messages`），程序不做路径补全 |
| `AI_MODEL` | 主模型名称，默认 `glm-4.7-flash` |
| `AI_FALLBACK_MODELS` | 主模型返回 429、529 或 5xx 时的备用模型列表，多个模型以逗号分隔；使用默认智谱配置时自动回退至 `glm-4.5-flash` |
| `AI_THINKING` | 思考模式开关，可填 `disabled` 或 `enabled`；未设置时仅对 GLM 4.5 及以上模型默认关闭思考，其他模型不传此字段 |

上述变量同时兼容 `ZHIPU_API_URL`、`ZHIPU_MODEL`、`ZHIPU_FALLBACK_MODELS` 与 `ZHIPU_THINKING` 等旧名称。

## 离线与安全说明

- **隐私与鉴权**：应用不包含第三方统计或遥测，字体随应用本地打包。访问密钥仅在服务端校验，会话通过 HttpOnly Cookie 维护；如需使所有设备的登录态失效，更换 `SESSION_SECRET` 并重新部署即可。
- **离线能力**：首次使用须联网登录并完成初始同步；之后离线状态下可查看已同步账目并进行新增、修改和删除操作，恢复网络后自动同步。账户、分类、预算与周期规则管理需在联网状态下进行。
- **本地存储**：未同步操作暂存于浏览器 IndexedDB 中，清除浏览器数据或卸载 PWA 可能导致尚未同步的记录丢失。存在待同步记录时，应用会阻止退出登录以避免误删。

## 本地开发

```bash
npm run dev        # 启动本地开发服务（默认 http://127.0.0.1:5173，同时提供前端与 API）
npm run dev:lan    # 面向局域网开放开发服务，便于真机调试，仅限可信网络使用
npm run typecheck  # 类型检查
npm test           # 运行单元测试
npm run build      # 构建生产产物
```

数据库迁移、演示数据写入、浏览器测试及资源生成等其他脚本请查阅 [package.json](./package.json)。执行 `npm run test:e2e` 时会直接读写真实数据库，请务必使用独立的测试数据库。

## 技术栈与许可

项目基于 Vue 3、TypeScript、Vite、Tailwind CSS v4、shadcn-vue、Pinia、Dexie、Drizzle ORM、Neon PostgreSQL 与 Vercel Serverless 构建。

界面中的数字与拉丁字符使用 [IBM Plex Mono](https://github.com/IBM/plex)，中文使用 [缝合像素字体](https://github.com/TakWolf/fusion-pixel-font) 子集，两者均采用 OFL-1.1 许可（详见 [OFL.txt](./src/assets/fonts/OFL.txt)）。

本项目基于 [AGPL-3.0](./LICENSE) 协议开源：可自由使用与修改，若将修改后的版本部署对外提供网络服务，须公开相应的修改源码。
