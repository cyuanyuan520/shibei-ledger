# 拾贝记账

个人自部署的记账 PWA，采用小票式界面。无需注册，使用访问密钥登录，数据保存在自己的数据库中。

## 功能

| 功能 | 说明 |
|---|---|
| 记账 | 支出、收入、转账；两级分类；多账户；余额随流水更新 |
| 自动记账 API | `POST /api/transactions/ocr`，适配 iOS 快捷指令截屏 OCR，调用智谱 `glm-4.7-flash` 自动提取并落库 |
| 概览 | 月度收支、结余、日均支出、最近账目和预算进度 |
| 流水 | 按日分组，支持月份切换、记账日历和加载更多 |
| 统计 | 分类占比圆环、收支与同期对比、分类排行、预算执行、近 6／12 个月趋势、每日收支和消费习惯 |
| 预算 | 月度总预算和一级支出分类预算，超支不影响记账 |
| 周期记账 | 按天、周、月、年重复；Vercel 每日定时补记 |
| 导出 | JSON 导出全部数据，CSV 导出流水 |
| PWA | 可安装到主屏幕；首次联网同步后可离线查看、新增、修改和删除账目，联网后自动同步 |

暂不支持账单导入、深色模式、多币种、标签和全文搜索。

## 部署

需要 Node.js 20.19 或更新版本，以及 Vercel 和 Neon 账户。

### 1. 获取代码

```bash
git clone https://github.com/cyuanyuan520/shibei-ledger.git
cd shibei-ledger
npm install
```

### 2. 配置数据库

在 [Neon](https://neon.tech) 创建数据库，将两种连接地址填入 `.env.local`：

```bash
cp .env.example .env.local
```

| 变量 | 用途 | 地址要求 |
|---|---|---|
| `DATABASE_URL` | 应用读写 | 主机名包含 `-pooler` |
| `DATABASE_URL_UNPOOLED` | 数据库迁移 | 使用直连地址 |

连接地址需保留 `sslmode=require`。其他可选配置见 `.env.example`。

```bash
npm run db:setup
```

该命令执行迁移，并写入 96 个预置分类和 5 个账户。重复执行不会重建已改名的预置项，也不会覆盖用户的名称、归档状态或初始余额。

### 3. 配置访问密钥

在 `.env.local` 里直接填写明文访问密钥，至少 16 位；建议用密码管理器生成随机强密码：

```bash
APP_ACCESS_KEY="你的访问密钥"
SESSION_SECRET="至少 32 位的随机串"
```

也可以运行下面的命令生成随机值，输出同样直接写入环境变量：

```bash
npm run secrets
```

`APP_ACCESS_KEY` 只在服务端读取，不会进入前端构建。部署平台的管理员能看到该变量，请使用足够强的随机密钥。

### 4. 部署到 Vercel

将代码推送到自己的 GitHub 仓库，在 Vercel 导入项目，并设置以下环境变量：

```text
DATABASE_URL
DATABASE_URL_UNPOOLED
APP_ACCESS_KEY
SESSION_SECRET
CRON_SECRET
```

数据库与函数须在同一区域，否则每次查询都要跨区往返。本项目在 `vercel.json` 里把函数区域设为 `sin1`（新加坡），部署的数据库也应建在同一区域；换用其它区域时须同时修改这两处。已部署的项目可查看响应头 `x-vercel-id` 确认实际执行区域。
部署后打开网址，输入访问密钥即可使用。

`CRON_SECRET` 自己生成（如 `openssl rand -hex 32`），**不要复用 `APP_ACCESS_KEY`**：它只用来让定时任务进得来，泄漏了也不会连带泄漏账目。变量名必须叫 `CRON_SECRET`，因为 Vercel Cron 只会把同名变量放进 `Authorization: Bearer`，改不了。

### 定时任务

`vercel.json` 只配一条 cron（每天 UTC 17:00，即北京时间次日凌晨 1 点，Hobby 套餐照样够用），入口统一为 `GET /api/cron`。它按 `server/_lib/cron-jobs.ts` 里的**任务数组**顺序跑完所有任务，所以以后加任务只改那个数组，不用再动 `vercel.json`：

| 任务 | 做什么 |
| --- | --- |
| `recurring-catch-up` | 补记到期周期账目：按规则中的发生日期入账，数据库唯一索引防重；单次最多 800 笔，未补完会在下次执行继续 |

需要不同频率的任务，在任务自己里判断「今天该不该跑」，不要为它单开一条 cron。响应形如 `{ jobs: [{ name, ok, durationMs, result?, error? }] }`：单个任务失败不影响后面的任务，但有失败时整体返回 500，便于在 Vercel 的 Cron Jobs 日志里一眼看到。

补记只在服务端发生：定时任务每天跑一次，另外新建或修改周期规则时会在保存请求里立刻补一次（兑现「保存后约补记 N 笔」）。打开应用不会触发补记，所以长期不打开时这些账目要等下一次定时任务才生成；到期账目仍按发生日期入账，重复执行不会产生重复记录。需要立刻补出来时，可带登录 Cookie 手动调 `POST /api/recurring/run`。

### 5. 安装到手机

- iPhone：Safari → 分享 → 添加到主屏幕。
- Android：Chrome → 菜单 → 安装应用。

安装名称为「拾贝记账」。已有主屏图标可能保留安装时的旧名称，重新安装可更新名称；服务端账目不受影响。

### 6. iOS 快捷指令 OCR 自动记账

在部署环境变量中配置 AI 接口即可通过 `POST /api/transactions/ocr` 自动解析截屏 OCR 文本并写入数据库。接口地址、模型、API Key 均支持环境变量自由修改（支持任意 OpenAI 兼容端点或 Anthropic 兼容端点，并兼容 `ZHIPU_*` 别名）：

| 环境变量（兼容别名） | 默认值 | 说明 |
|---|---|---|
| `AI_API_KEY`（`ZHIPU_API_KEY`） | 必填 | 模型服务 API Key |
| `AI_API_URL`（`ZHIPU_API_URL`） | `https://open.bigmodel.cn/api/paas/v4/chat/completions` | **完整接口请求地址**（按原样请求，不自动补全路径；如接 Anthropic 协议需填完整路径 `.../v1/messages`） |
| `AI_MODEL`（`ZHIPU_MODEL`） | `glm-4.7-flash` | 主模型名称 |
| `AI_FALLBACK_MODELS`（`ZHIPU_FALLBACK_MODELS`） | 智谱默认 `glm-4.5-flash` | 主模型遇 `429/529/5xx` 时的备用模型（逗号分隔，置空关闭） |
| `AI_THINKING`（`ZHIPU_THINKING`） | GLM 4.5+ 默认 `disabled` | 推理思考开关（`disabled` / `enabled`） |

- **接口地址**：`POST https://<你的域名>/api/transactions/ocr`
- **鉴权方式**：请求头 `Authorization: Bearer <你的 APP_ACCESS_KEY>`（或 `X-Api-Key: <你的 APP_ACCESS_KEY>`；浏览器已登录会话也可直接调用）
- **请求体（JSON）**：

```json
{
  "ocrText": "从截屏提取的原始 OCR 文本",
  "dryRun": false
}
```

也支持直接以 `text/plain` 发送纯文本，或使用 `text` 作为 `ocrText` 的别名；可选传入 `occurredOn`（`YYYY-MM-DD` 覆盖日期）、`accountId`（强制账户）、`defaultAccountId`（未识别到账户时的默认账户）和 `id`（UUID 幂等去重）。

- **响应示例**：

```json
{
  "saved": true,
  "summary": "已记账：支出 ¥49.90 · 购物 › 数码 · 储蓄卡（闲鱼 · 笔记本清灰换相变）",
  "parsed": { "...": "AI 还原出的金额、日期、分类、账户与备注" },
  "transaction": { "...": "已保存的完整流水记录" }
}
```

**iOS 快捷指令编排建议**（配合「轻点背面」或操作按钮一键记账）：
1. **截屏**（Take Screenshot）。优先打开微信、支付宝等支付平台的单笔交易详情，保留实付金额、交易时间、商户和付款方式。美团等订单详情保留订单内容和已支付区域即可，广告和问卷可以裁掉。
2. **从图像中提取文本**（Extract Text from Image）
3. **获取 URL 内容**（Get Contents of URL）：
   - URL：`https://<你的域名>/api/transactions/ocr`
   - 方法：`POST`
   - 标头：`Authorization` = `Bearer <你的 APP_ACCESS_KEY>`、`Content-Type` = `application/json`
   - 请求体：`JSON`，键 `ocrText` 设为上一步提取的文本
4. **获取词典值**（Get Dictionary Value）：取键 `summary`（失败时可取 `error`）
5. **显示通知**（Show Notification）：显示该摘要

在请求体里加 `"dryRun": true` 可在入账前核对解析结果和 `summary`。明确实付金额冲突时，接口会返回错误，请打开单笔支付详情重新截图。

## 开发与验证

```bash
npm run dev
npm run typecheck
npm test
npm run build
```

`npm run test:browser` 对 4173 端口的生产预览运行浏览器测试，所有 API 均由内存模拟，不会访问真实数据库。先运行构建及 `npm run preview`，并安装 Playwright Chromium；也可设置 `PLAYWRIGHT_CHANNEL=chrome` 使用本机 Chrome。

开发服务器默认位于 `http://127.0.0.1:5173`，同时提供前端和 API。真机预览可运行 `npm run dev:lan`；该模式会向局域网开放开发服务与源码，请仅在可信网络中使用。

本地开发与 Vercel 共用 `api/index.ts`，现有 `/api/...` 地址不变。业务处理器与公共代码位于 `server/`，部署时只生成一个 Function，符合 Hobby 的数量限制。根 TypeScript 配置启用 Node 类型，`api/tsconfig.json` 同时负责将 `.ts` 相对导入重写为构建后的 `.js`。

集成测试需要先启动开发服务器，再设置访问密钥：

```bash
APP_ACCESS_KEY="你的访问密钥" npm run test:e2e
```

集成测试会读写真实数据库。请使用测试数据库：测试可能覆盖并删除已有的当月总预算，异常中断也可能留下测试流水。登录限流测试默认跳过，设置 `RUN_RATE_LIMIT_TEST=1` 后会限制当前 IP 的登录尝试。

### 其他命令

| 命令 | 作用 |
|---|---|
| `npm run preview` | 预览生产构建 |
| `npm run test:watch` | 持续运行单元测试 |
| `npm run db:generate` | 根据数据模型生成迁移 |
| `npm run db:migrate` | 执行数据库迁移 |
| `npm run db:seed` | 写入缺失的预置分类与账户 |
| `npm run db:studio` | 查看数据库 |
| `npm run seed:demo` | 写入演示数据；已有数据时拒绝执行 |
| `npm run seed:demo -- --force` | 清空流水、预算与周期规则后重新写入演示数据 |
| `npm run font` | 根据源码字符生成中文字体子集 |
| `npm run icons` | 根据 SVG 生成 PWA 图标 |
| `npm run secrets` | 生成随机的访问密钥与会话签名密钥 |

## 数据规则

- 金额以整数分存储与传输，界面显示元；日期以 `YYYY-MM-DD` 表示。
- 当前余额等于初始余额加流水变动；转账不计入收入或支出。
- 日均支出：当前月按已过天数计算，历史月按整月天数计算。
- 分类预算包含子分类支出，只允许为一级支出分类设置预算。
- 周期规则从开始日期推算；当月无指定日期时取月末，下月仍按原日期。
- 停用或删除周期规则会保留已有账目；提前开始日期可能重新生成已删除的周期账目。
- JSON 金额单位为分；CSV 金额单位为元，汇总收支时须排除转账。
- 单次最多导出 20,000 笔，可通过导出接口的 `from`、`to` 参数缩小日期范围。

## 隐私与安全

数据库凭据仅在服务端使用，无第三方分析或遥测。字体由应用自行提供。

访问密钥保存在服务端环境变量里，只在服务端校验，不出现在前端代码和响应中。会话使用 HttpOnly Cookie。账目使用 Dexie / IndexedDB 保存在本机，未同步操作先持久化再发送；服务端按客户端 UUID 去重，避免断线重试重复记账。打开应用、恢复网络或回到前台时自动同步；应用关闭期间的待同步记录在下次打开时继续同步。多设备修改同一笔账目时，以服务端最后接受的修改为准。

首次使用须联网登录并完成同步。离线时可切换月份查看全部已同步账目；预算仅支持已联网查看过的月份，账户、分类、预算及周期规则管理仍需联网，周期账目由服务端每天定时补记，联网同步后可见。应用会申请持久化存储，但清除浏览器数据或卸载应用仍可能删除未同步账目。退出登录会清除本机登录状态、账目和缓存，不删除数据库中的账目；尚有待同步记录时会阻止退出。会话过期时保留待同步记录，重新登录后继续同步。更换 `SESSION_SECRET` 可使所有设备的现有会话失效。

## 显示限制

移动设备模拟器可能显示撕边阴影横线，请以真机显示为准。iOS 主屏应用使用透明状态栏，内容延伸到屏幕边缘，顶部文字与按钮避开安全区。

底部导航与 Home Indicator 共用连续的黑色背景。按钮按底部安全区下沉最多 12px，导航总高度不变；34px 安全区设备保留 22px 手势间距，较小安全区减少或取消下沉，无安全区设备保持原布局。Android 保留状态栏中的时间与电量；状态栏和系统导航栏能否透明、允许内容绘制在其下方，取决于浏览器、安装方式与系统版本。台面色的 `theme-color` 仅用于不支持透明系统栏时的配色，不会强制启用透明状态栏。应用不使用隐藏系统栏的 `fullscreen` 模式。

## 技术与许可

Vue 3、TypeScript、Vite、Tailwind CSS v4、shadcn-vue、Pinia、Vue Router、Drizzle ORM、Neon PostgreSQL、Workbox 和 Vitest。

交互动画使用 MIT 许可的 [Motion](https://motion.dev/)：统一弹簧曲线、方向切页、分段选项滑块、面板下拉与回弹、小票和图表过渡。系统开启“减少动态效果”时跳过位移与弹簧动画，金额始终立即显示实际数值。

数字与拉丁字母使用 [IBM Plex Mono](https://github.com/IBM/plex)，中文使用 [缝合像素字体](https://github.com/TakWolf/fusion-pixel-font)的子集。字体许可为 OFL-1.1，见 `src/assets/fonts/OFL.txt`。

项目采用 [AGPL-3.0](./LICENSE)，Copyright © 2026 cyuanyuan520。可以免费用、随便改；如果把改过的版本放到网上给别人用，就要公开改过的源码。
