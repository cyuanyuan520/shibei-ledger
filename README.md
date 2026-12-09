# 拾贝记账

个人自部署的记账 PWA，采用小票式界面。无需注册，使用访问密钥登录，数据保存在自己的数据库中。

## 功能

| 功能 | 说明 |
|---|---|
| 记账 | 支出、收入、转账；两级分类；多账户；余额随流水更新 |
| 自动记账 API | `POST /api/transactions/ocr`，适配 iOS 快捷指令截屏 OCR，调用智谱 `glm-4.7-flash` 自动提取并写入数据库 |
| 概览 | 月度收支、结余、日均支出、最近账目和预算进度 |
| 流水 | 按日分组，支持月份切换、记账日历和加载更多 |
| 统计 | 分类占比圆环、收支与同期对比、分类排行、预算执行、近 6／12 个月趋势、每日收支和消费习惯 |
| 预算 | 月度总预算和一级支出分类预算，超支不影响记账 |
| 周期记账 | 按天、周、月、年重复；Vercel 每日定时补记 |
| 导出 | JSON 导出全部数据，CSV 导出流水 |
| PWA | 可安装到主屏幕；首次联网同步后可离线查看、新增、修改和删除账目，联网后自动同步 |

暂不支持账单导入、深色模式、多币种、标签和全文搜索。

## 部署

需要 Node.js 20.19+、一个 Neon 数据库和一个 Vercel 账户。

### 1. 拉代码

```bash
git clone https://github.com/cyuanyuan520/shibei-ledger.git
cd shibei-ledger
npm install
cp .env.example .env.local
```

### 2. 填环境变量

在 `.env.local` 里填这 5 个变量，稍后 Vercel 里填一样的值：

| 变量 | 填什么 |
|---|---|
| `DATABASE_URL` | 应用连数据库用。填 Neon 的 `-pooler` 地址，保留 `sslmode=require` |
| `DATABASE_URL_UNPOOLED` | 建表、迁移用。填 Neon 的直连地址，同样保留 `sslmode=require` |
| `APP_ACCESS_KEY` | 登录时输入的访问密钥，至少 16 位 |
| `SESSION_SECRET` | 会话签名密钥，至少 32 位，不能和访问密钥相同 |
| `CRON_SECRET` | 定时任务密钥，至少 16 位，不要复用访问密钥；不填的话每天的补记任务会失败 |

不想自己编密码，跑 `npm run secrets`，它会把 `APP_ACCESS_KEY` 和 `SESSION_SECRET` 打印成能直接粘贴的两行。

`SESSION_TTL_DAYS` 可选，表示登录保持多少天，默认 400。

### 3. 建表并写入预置数据

```bash
npm run db:setup
```

跑完就有表、96 个分类和 5 个账户。命令可以重复执行，不会覆盖你改过的名字、归档状态和初始余额。

### 4. 部署到 Vercel

把代码推到自己 fork 的 GitHub 仓库，在 Vercel 导入项目，填上第 2 步的 5 个变量，部署。

`vercel.json` 把函数固定在 `sin1`（新加坡）。Neon 数据库也建在新加坡，否则每次查询都要跨区跑。想换区域就同时改 Neon 和 `vercel.json` 里的 `regions`。

部署完打开网址，输入 `APP_ACCESS_KEY` 即可使用。

### 5. 定时任务

`vercel.json` 只有一条 cron：每天 UTC 17:00（北京时间次日 1 点）请求 `GET /api/cron`，按 `server/_lib/cron-jobs.ts` 里的任务数组依次执行。现在只有一个任务：把到期的周期账目补记进去，单次最多 800 笔，没补完下次接着补。

Vercel 调用时会把 `CRON_SECRET` 放进 `Authorization: Bearer`，所以变量名不能改。保存或修改周期规则时会立刻补记一次，打开应用不会触发。想手动补，可以带登录 Cookie 调 `POST /api/recurring/run`。

### 6. 安装到手机

- iPhone：用 Safari 打开，分享 → 添加到主屏幕。
- Android：用 Chrome 打开，菜单 → 安装应用。

### 7. iOS 快捷指令自动记账（可选）

配好 AI 接口后，`POST /api/transactions/ocr` 能把截屏文字解析成账目，直接写进数据库。

| 变量 | 说明 |
|---|---|
| `AI_API_KEY` | 必填，模型服务的 API Key，也可写 `ZHIPU_API_KEY` |
| `AI_API_URL` | 完整请求地址，默认 `https://open.bigmodel.cn/api/paas/v4/chat/completions`；换别的服务要填完整路径，程序不会补 |
| `AI_MODEL` | 主模型，默认 `glm-4.7-flash` |
| `AI_FALLBACK_MODELS` | 主模型报 429、529 或 5xx 时换用的模型，逗号分隔；用默认智谱地址和模型时默认 `glm-4.5-flash` |
| `AI_THINKING` | `disabled` 或 `enabled`；不填时 GLM 4.5+ 默认关闭思考，其他模型不传这个参数 |

请求示例：

```bash
curl -X POST https://<你的域名>/api/transactions/ocr \
  -H "Authorization: Bearer <APP_ACCESS_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"ocrText": "截屏识别出的文字"}'
```

返回里的 `summary` 是给人看的一句话结果。加 `"dryRun": true` 只解析、不写库。

快捷指令这样做：

1. 截屏。微信、支付宝的单笔账单详情最好，金额、时间、商户、付款方式都在。
2. 从图像中提取文本。
3. 获取 URL 内容：`POST https://<你的域名>/api/transactions/ocr`，标头 `Authorization: Bearer <APP_ACCESS_KEY>`，请求体选 JSON，`ocrText` 填上一步的文本。
4. 取返回的 `summary`，用「显示通知」弹出来。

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
