# 拾贝记账

一个自部署给自己用的记账 PWA，界面做成纸质小票的样子。不用注册账号，也不用管什么会员和云同步服务，一把访问密钥登录，所有账目都存在你自己的数据库里。

## 主要功能

- **日常记账**：支出、收入、转账，两级分类 + 多账户，账户余额随流水自动变动。
- **预算与周期账**：支持月度总预算和一级分类预算（超支只提醒不拦着记账）；房租、订阅这类固定开支可以设周期规则，由定时任务每天自动补记。
- **统计与导出**：概览页看当月收支和预算进度，统计页看分类占比、同比、近 6/12 个月趋势和消费习惯；支持 JSON 全量备份和 CSV 流水导出。
- **离线 PWA**：装到手机主屏幕后，没网也能看流水、记账、改删，联网自动同步。
- **截屏自动记账**：配合 iOS 快捷指令，把微信/支付宝账单截屏文字丢给 `/api/transactions/ocr`，让 AI 自动解析金额、分类和账户并入账。

定位是单人自用，目前**不做**多币种、深色模式、账单导入、标签和全文搜索。

## 快速部署

需要 **Node.js 20.19+**，以及一个 **Neon**（PostgreSQL）和一个 **Vercel** 账号，两者免费额度就够用。

### 1. 拉代码并准备环境变量

```bash
git clone https://github.com/cyuanyuan520/shibei-ledger.git
cd shibei-ledger
npm install
cp .env.example .env.local
```

在 `.env.local` 里填好下面 5 个必填变量（后面配 Vercel 时填同一套值）：

| 变量 | 说明 |
|---|---|
| `DATABASE_URL` | Neon 带 `-pooler` 的连接串，保留 `sslmode=require`（应用读写用） |
| `DATABASE_URL_UNPOOLED` | Neon 不带 `-pooler` 的直连串，保留 `sslmode=require`（建表迁移用） |
| `APP_ACCESS_KEY` | 登录时输入的访问密钥，至少 16 位 |
| `SESSION_SECRET` | 会话签名密钥，至少 32 位，别和 `APP_ACCESS_KEY` 相同 |
| `CRON_SECRET` | 定时任务密钥，至少 16 位，也别和 `APP_ACCESS_KEY` 相同；不配的话周期账自动补记会失败 |

懒得自己编密钥可以直接跑 `npm run secrets`，会直接生成 `APP_ACCESS_KEY` 和 `SESSION_SECRET`。另外还有个可选的 `SESSION_TTL_DAYS`，控制登录态保留天数，默认 400 天。

### 2. 初始化数据库

```bash
npm run db:setup
```

会建好表并写入一套预置分类和常用账户，装完就能直接记。命令是幂等的，重复跑不会覆盖你改过的名字、归档状态和初始余额。

### 3. 部署到 Vercel

把仓库 fork 到自己账号，在 Vercel 导入并填好上面的环境变量即可部署。

> `vercel.json` 默认把函数固定在新加坡（`sin1`），Neon 建库时也建议选新加坡，不然跨区查库延迟会很明显。要换区域的话，Neon 和 `vercel.json` 里的 `regions` 一起改。

周期记账的定时任务已经写在 `vercel.json` 里（每天北京时间凌晨 1:00 触发 `GET /api/cron`），只要 Vercel 里配了 `CRON_SECRET` 就会自动跑起来。新建或修改周期规则时也会立即补记一次。

部署完打开站点，用 `APP_ACCESS_KEY` 登录就能用：

- **iPhone**：Safari 打开 → 分享 →「添加到主屏幕」
- **Android**：Chrome 打开 → 菜单 →「安装应用」

## 截屏自动记账（iOS 快捷指令，可选）

想用截屏自动记账，先在环境变量里配上 AI 接口。默认对接智谱免费模型，去[智谱开放平台](https://open.bigmodel.cn)注册并完成实名认证，创建一个 API Key 填到 `AI_API_KEY` 就行。

也可以换成任意 OpenAI 兼容或 Anthropic 兼容服务，把完整接口地址和模型名填上即可：

| 变量 | 说明 |
|---|---|
| `AI_API_KEY` | 必填，模型服务的 API Key |
| `AI_API_URL` | 完整接口地址，默认智谱 `https://open.bigmodel.cn/api/paas/v4/chat/completions`；换别家时要写到 `.../chat/completions` 或 `.../messages`，程序不会自动拼路径 |
| `AI_MODEL` | 主模型，默认 `glm-4.7-flash` |
| `AI_FALLBACK_MODELS` | 主模型遇到 429/529/5xx 时的备用模型，逗号分隔（默认智谱下自动回退 `glm-4.5-flash`） |
| `AI_THINKING` | 可填 `disabled` / `enabled`；不填时仅对 GLM 4.5+ 默认关闭思考，其他模型不传该字段 |

（以上变量也兼容旧的 `ZHIPU_API_KEY`、`ZHIPU_API_URL`、`ZHIPU_MODEL` 等写法。）

**iOS 快捷指令搭法：**

1. **截屏**（微信或支付宝的单笔账单详情页最全，金额、时间、商户、付款方式都在里面）
2. **从图像中提取文本**
3. **获取 URL 内容**：
   - URL：`https://<你的域名>/api/transactions/ocr`
   - 方法：`POST`
   - 请求头：`Authorization: Bearer <APP_ACCESS_KEY>`
   - 请求体（JSON）：`{"ocrText": <上一步提取的文本>}`
4. **显示通知**：从返回 JSON 里取出 `summary` 字段弹出来——成功时是入账摘要，失败时会直接告诉你报错原因。

搭之前可以先用 `curl` 测一下，加上 `"dryRun": true` 可以只看解析结果、不写库：

```bash
curl -X POST https://<你的域名>/api/transactions/ocr \
  -H "Authorization: Bearer <APP_ACCESS_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"ocrText": "美团外卖 支出 28.50 招商银行储蓄卡", "dryRun": true}'
```

## 离线与数据说明

- **数据只走自己的库**：没有第三方统计和遥测，字体也是本地打包的；访问密钥只在服务端校验，登录态走 HttpOnly Cookie。想把所有设备踢下线，改掉 `SESSION_SECRET` 重新部署就行。
- **离线怎么用**：首次必须联网登录并同步一次；之后离线可正常查看已同步账目并新增、修改、删除，恢复网络后自动补传。账户、分类、预算和周期规则的管理需要联网。
- **注意浏览器清理**：未同步账目暂存在本机 IndexedDB，清除浏览器数据或卸载 PWA 会丢掉还没传上去的记录；退出登录前如果还有未同步记录会被拦住，避免误删。

## 本地开发

```bash
npm run dev        # 启动开发服务（默认 http://127.0.0.1:5173，前后端一起起）
npm run dev:lan    # 局域网真机调试（会暴露开发服务，仅在可信网络用）
npm run typecheck  # 类型检查
npm test           # 单元测试
npm run build      # 生产构建
```

数据库迁移、演示数据、浏览器测试、字体子集生成等脚本都在 [package.json](./package.json) 里。注意 `npm run test:e2e` 会直接读写真实数据库，千万别对着生产库跑。

## 技术栈与协议

Vue 3、TypeScript、Vite、Tailwind CSS v4、shadcn-vue、Pinia、Dexie、Drizzle ORM、Neon PostgreSQL、Vercel Serverless。

数字和英文用 [IBM Plex Mono](https://github.com/IBM/plex)，中文用 [缝合像素字体](https://github.com/TakWolf/fusion-pixel-font)子集，字体协议均为 OFL-1.1（见 [OFL.txt](./src/assets/fonts/OFL.txt)）。

代码采用 [AGPL-3.0](./LICENSE) 协议开源。自用免费、随便改；如果把改过的版本部署出来给别人用，需要公开修改后的源码。
