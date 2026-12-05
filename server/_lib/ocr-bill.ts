/** 面向 iOS 快捷指令 OCR 混乱文本的账单还原提示词、模型输出校验与账簿实体映射。 */
import { z } from 'zod'
import type { OcrTransactionParsedDto } from '../../shared/contracts.ts'
import type { AccountKind, CategoryKind, TransactionKind } from '../../shared/domain.ts'
import { ApiError } from './http.ts'
import { MAX_AMOUNT_CENTS } from './validators.ts'
import { callZhipuJson, type ChatMessage } from './zhipu.ts'

export interface OcrCategoryOption {
  id: string
  name: string
  kind: CategoryKind
  parentId: string | null
  seedKey: string | null
}

export interface OcrAccountOption {
  id: string
  name: string
  kind: AccountKind
  seedKey: string | null
}

export interface OcrExtractionContext {
  ocrText: string
  today: string
  categories: readonly OcrCategoryOption[]
  accounts: readonly OcrAccountOption[]
  /** 调用方显式覆盖日期（YYYY-MM-DD） */
  overrideOccurredOn?: string
  /** 调用方显式指定账户（优先生效） */
  overrideAccountId?: string
  /** AI 未匹配到账户时的回退账户 */
  defaultAccountId?: string
}

const rawModelBillSchema = z.object({
  isBill: z.boolean().default(true),
  kind: z.enum(['expense', 'income', 'transfer']).default('expense'),
  amount: z.union([z.number(), z.string()]).nullable().optional(),
  amountCents: z.number().int().optional(),
  occurredOn: z.string().nullable().optional(),
  merchant: z.string().nullable().optional(),
  item: z.string().nullable().optional(),
  paymentMethod: z.string().nullable().optional(),
  categoryPath: z.string().nullable().optional(),
  accountName: z.string().nullable().optional(),
  toAccountName: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).optional(),
  reason: z.string().nullable().optional(),
})

export type RawModelBill = z.infer<typeof rawModelBillSchema>

interface CategoryEntry {
  id: string
  name: string
  kind: CategoryKind
  parentId: string | null
  parentName: string | null
  fullPath: string
  seedKey: string | null
}

function buildCategoryCatalog(categories: readonly OcrCategoryOption[]): CategoryEntry[] {
  const byId = new Map(categories.map((c) => [c.id, c]))
  return categories.map((cat) => {
    const parent = cat.parentId ? byId.get(cat.parentId) ?? null : null
    return {
      id: cat.id,
      name: cat.name,
      kind: cat.kind,
      parentId: cat.parentId,
      parentName: parent?.name ?? null,
      fullPath: parent ? `${parent.name} > ${cat.name}` : cat.name,
      seedKey: cat.seedKey,
    }
  })
}

function formatCategoryPromptSection(categories: readonly OcrCategoryOption[], kind: CategoryKind): string {
  const roots = categories.filter((c) => c.kind === kind && c.parentId === null)
  const childrenByParent = new Map<string, OcrCategoryOption[]>()
  for (const cat of categories) {
    if (cat.kind !== kind || cat.parentId === null) continue
    const list = childrenByParent.get(cat.parentId) ?? []
    list.push(cat)
    childrenByParent.set(cat.parentId, list)
  }

  if (roots.length === 0) return '（无可用分类）'

  return roots
    .map((root) => {
      const children = childrenByParent.get(root.id) ?? []
      if (children.length === 0) return `- ${root.name}`
      return `- ${root.name} > ${children.map((c) => c.name).join('、')}`
    })
    .join('\n')
}

function formatAccountPromptSection(accounts: readonly OcrAccountOption[]): string {
  if (accounts.length === 0) return '（无可用账户）'
  return accounts.map((a) => `- ${a.name} (${a.kind})`).join('\n')
}

const SYSTEM_PROMPT = `你是一个极度精准的中文账单 OCR 还原与自动记账助手。
用户会通过 iOS 快捷指令把手机截屏经 Apple 实况文本（Live Text）识别出的原始文本发送给你。
Apple OCR 经常把左右双栏排版拆成上下两段、把标题插在中间、夹杂顶部状态栏和按钮乱码。你的核心能力是：把这些混乱碎片重新拼凑成一张完整、准确的账单，并严格输出单个 JSON 对象。

【账单拼凑与提取规则】
1. 左右分栏重组：
   - 支付宝、微信、京东、美团等详情页经 iOS OCR 后，常出现一整段左列字段名（如“当前状态 / 支付时间 / 商品 / 收单机构 / 支付方式 / 交易单号”或“支付时间 / 付款方式 / 商品说明 / 支付奖励”），紧接着才出现一整段右列对应值（甚至中间夹着商户名和金额），有时因为某字段换行还会错位一行。
   - 请根据语义与格式特征（日期时间、银行卡/零钱、机构全称、商户/商品描述、长单号）把字段名与字段值重新配对还原。

2. 强力去噪：
   - 忽略顶部状态栏时间（首行孤立的“01:03 =”、“01:09 2”、“01:24 1”）、信号电量乱码（“三今口”、“一三”）、返回/箭头/图标误识别字符（“<”、“>”、“回”、“园”、“④”、“◎”）。
   - 忽略营销与按钮文案（如“回头客超2万”、“月销超10万件”、“支持7天无理由退货”、“立即领取10积分”、“已解锁xx贴纸”、“使用记账本”、“账单管理”、“评价晒单”、“再次购买”、“联系商家”、“查看往来记录”、“对此订单有疑问”）。
   - 忽略物流与隐私信息：快递员姓名、收件人姓名、脱敏手机号（如 138****1234）、快递柜/收货地址，绝不能把快递员或收件人当成商户名！

3. 实付金额与交易方向（最重要）：
   - 优先提取最核心的实际支付/收款金额：如账单顶部带正负号的大字金额（-29.49、-49.90、+100.00）或“实付款 / 合计 / 到手”金额。
   - 当电商页面同时出现多个价格数字（如划线原价 ·44.43、优惠共减 ¥7.8、到手 ¥36.63、合计 ¥36.63、商品规格 1.8L/304钢、银行卡尾号 8642、积分数字、订单号）时，必须严格锁定最终“实付款 / 合计 / 到手价”（如 36.63），绝不误取原价、减免额、规格数或尾号！
   - amount 必须输出正数（单位：元，最多两位小数，不含货币符号和正负号）。
   - kind 判断：
     * "expense"：付款、消费、网购、外卖、打车、带减号金额（-xx.xx）。
     * "income"：收款、工资、红包收入、退款到账、带加号金额（+xx.xx）。
     * "transfer"：明确的本人账户间划转（如零钱提现到银行卡、银行卡充值零钱、还本人信用卡）。
   - 如果整段文本根本不是账单/订单/支付记录，或者完全找不到任何可信交易金额，必须输出 {"isBill": false, "reason": "简短原因"}。

4. 日期提取与多时间消歧：
   - 将“2026年12月2日 22:55:41”、“2026-12-04 20:39:40”、“2026/12/4”等统一转为 "YYYY-MM-DD"。
   - 若同时出现多个时间戳（如“支付时间”和“乘车时间 / 下单时间 / 签收时间”），优先取“支付时间 / 付款时间 / 交易时间”。
   - 若整段文本只有状态栏时刻（如“01:09”）而没有任何年月日（常见于京东/淘宝订单详情页），occurredOn 必须为 null，严禁编造日期！

5. OCR 错字纠偏与语义推理：
   - 自动纠正明显的中文 OCR 形近错字（如“闹鱼”→“闲鱼”、“商品説明”→“商品说明”、“支什宝”→“支付宝”）。
   - 若商品说明仅为“收钱码收款”、“商户单号 XP...”、“二维码收款”等无意义占位词，则以商户名和消费时间为主进行分类和备注，不要把无意义占位词或单号写进备注。

6. 严格匹配用户账簿分类与账户：
   - categoryPath 必须严格从用户提供的【可选支出分类】或【可选收入分类】中挑选，优先选具体的二级子分类（格式严格为 "一级分类 > 二级分类"，如 "餐饮 > 早餐"、"交通 > 打车"、"购物 > 家居家电"、"购物 > 数码"）；只有该一级分类没有子分类或实在无法细分时才选一级分类名；转账时 categoryPath 为 null。
   - 不要盲从支付宝/微信自带的粗分类！要结合商户、商品、消费时段判断：
     * 例：早间 06:00-10:00 的包子铺/豆浆/早餐店 → "餐饮 > 早餐"；午间/晚间餐馆 → "餐饮 > 午餐" / "晚餐"；
     * 例：闲鱼的“笔记本清灰 换相变” → "购物 > 数码"（或维修相关分类），而非“日用品”；
     * 例：花小猪/滴滴/高德/江南出行等网约车 → "交通 > 打车"；
     * 例：京东厨电/电热水壶/小家电 → "购物 > 家居家电"；
     * 例：生鲜超市/菜市场/果蔬店/买菜采买（如“生鲜超市”）→ 归入“餐饮”（若列表中有“买菜/生鲜/食材/水果”等对应子目则优先选该子目，否则选一级“餐饮”或按消费时段选对应正餐子目，不要归入“购物 > 日用品”）；
     * 例：便利店小额消费 → 结合场景归入“餐饮 > 零食”/“饮料”或“购物 > 日用品”。
   - accountName 必须严格从【可选账户】列表中挑选名称：
     * “零钱 / 微信零钱 / 零钱通” → 优先匹配微信钱包类账户；
     * “招商银行储蓄卡（8642）”、“中信银行储蓄卡（0894）”等 → 若列表中存在对应银行或尾号账户则选它，否则匹配通用储蓄卡账户；
     * “花呗 / 余额宝 / 支付宝余额” → 匹配支付宝类账户；
     * “信用卡” → 匹配信用卡类账户；
     * 若仅写“在线支付”且无法确认实际扣款账户，accountName 返回 null。

7. 简洁备注（note）：
   - 提炼成清晰干净的小票备注（建议 4~24 字，最多 40 字），常用格式：“商户 · 核心商品/服务”或“精简商户名”。
   - 剔除订单号、商户单号、“收钱码收款”、门店编码冗余前缀、快递信息、营销文案。

【严格输出格式】
只输出一个合法 JSON 对象，禁止输出任何 Markdown 标记或额外解释：
{
  "isBill": true,
  "kind": "expense",
  "amount": 36.63,
  "occurredOn": "2026-12-04",
  "merchant": "商户名或 null",
  "item": "核心商品/服务或 null",
  "paymentMethod": "原始支付方式文本或 null",
  "categoryPath": "一级分类 > 二级分类",
  "accountName": "匹配的可选账户名或 null",
  "toAccountName": null,
  "note": "简洁备注",
  "confidence": 0.95
}`

const FEW_SHOT_USER_1 = `当前日期参考：2026-12-05

【可选支出分类】
- 餐饮 > 早餐、午餐、晚餐、零食、饮料
- 交通 > 打车、公交地铁
- 购物 > 日用品、数码、家居家电
- 其他

【可选收入分类】
- 其他 > 退款、其他收入

【可选账户】
- 微信钱包 (ewallet)
- 支付宝 (ewallet)
- 储蓄卡 (debit)

【iOS OCR 原始文本】
08:21 =
<
账单详情
支付时间
付款方式
商品说明
支付奖励
早安包子铺
-6.50
交易成功
2026-12-04 08:15:22
某银行储蓄卡（1234）＞
收钱码收款
立即领取10积分
账单分类
餐饮美食＞`

const FEW_SHOT_ASSISTANT_1 = JSON.stringify({
  isBill: true,
  kind: 'expense',
  amount: 6.5,
  occurredOn: '2026-12-04',
  merchant: '早安包子铺',
  item: null,
  paymentMethod: '某银行储蓄卡（1234）',
  categoryPath: '餐饮 > 早餐',
  accountName: '储蓄卡',
  toAccountName: null,
  note: '早安包子铺',
  confidence: 0.96,
})

const FEW_SHOT_USER_2 = `当前日期参考：2026-12-05

【可选支出分类】
- 餐饮 > 早餐、午餐、零食
- 购物 > 日用品、数码、家居家电
- 其他

【可选收入分类】
- 其他 > 退款

【可选账户】
- 微信钱包 (ewallet)
- 储蓄卡 (debit)

【iOS OCR 原始文本】
01:09 2
◎完成
已准时送达
张快递
某写字楼快递柜
李某某 138****0000
自营
某品牌厨电自营旗舰店
月销超10万件
某品牌 1.8L【304钢】电热水壶
①到手¥36.63
·44.43
实付款
订单编号
支付方式
共减¥7.8 合计¥36.63>9900112233445566 复制
在线支付〉
再次购买`

const FEW_SHOT_ASSISTANT_2 = JSON.stringify({
  isBill: true,
  kind: 'expense',
  amount: 36.63,
  occurredOn: null,
  merchant: '某品牌厨电自营旗舰店',
  item: '1.8L 304钢电热水壶',
  paymentMethod: '在线支付',
  categoryPath: '购物 > 家居家电',
  accountName: null,
  toAccountName: null,
  note: '某品牌厨电 · 1.8L电热水壶',
  confidence: 0.93,
})

/** 构造发往智谱 glm-4.7-flash 的完整提示词消息序列。 */
export function buildOcrBillMessages(ctx: OcrExtractionContext): ChatMessage[] {
  const userContent = [
    `当前日期参考：${ctx.today}（仅作参考；若原文没有出现年月日，occurredOn 必须返回 null）`,
    '',
    '【可选支出分类】',
    formatCategoryPromptSection(ctx.categories, 'expense'),
    '',
    '【可选收入分类】',
    formatCategoryPromptSection(ctx.categories, 'income'),
    '',
    '【可选账户】',
    formatAccountPromptSection(ctx.accounts),
    '',
    '【iOS OCR 原始文本】',
    ctx.ocrText.trim(),
  ].join('\n')

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: FEW_SHOT_USER_1 },
    { role: 'assistant', content: FEW_SHOT_ASSISTANT_1 },
    { role: 'user', content: FEW_SHOT_USER_2 },
    { role: 'assistant', content: FEW_SHOT_ASSISTANT_2 },
    { role: 'user', content: userContent },
  ]
}

/** 校验并解析模型返回的 JSON 文本。 */
export function parseOcrModelJson(jsonText: string): RawModelBill {
  let raw: unknown
  try {
    raw = JSON.parse(jsonText)
  } catch {
    throw new ApiError(502, 'AI 返回的账单结果不是合法 JSON，请重试。', 'ai_service_error')
  }

  const parsed = rawModelBillSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ApiError(502, 'AI 返回的账单结构不完整，请重试。', 'ai_service_error')
  }
  return parsed.data
}

/** 将元（数字或带符号字符串）转为正整数分。 */
export function parseAmountToCents(raw: RawModelBill): number | null {
  if (typeof raw.amountCents === 'number' && Number.isInteger(raw.amountCents) && raw.amountCents > 0) {
    return raw.amountCents <= MAX_AMOUNT_CENTS ? raw.amountCents : null
  }
  if (raw.amount === null || raw.amount === undefined) return null

  let numeric: number
  if (typeof raw.amount === 'number') {
    numeric = raw.amount
  } else {
    const cleaned = raw.amount.replace(/[¥￥,\s]/g, '').replace(/^[+-]/, '')
    if (!/^\d+(?:\.\d{1,4})?$/.test(cleaned)) return null
    numeric = Number.parseFloat(cleaned)
  }

  if (!Number.isFinite(numeric) || numeric <= 0) return null
  const cents = Math.round(Math.abs(numeric) * 100)
  if (cents <= 0 || cents > MAX_AMOUNT_CENTS) return null
  return cents
}

/** 标准化各种常见中文/斜杠日期文本到 YYYY-MM-DD；无效则返回 null。 */
export function normalizeDateKey(input: string | null | undefined): string | null {
  if (!input) return null
  const trimmed = input.trim()
  if (!trimmed) return null

  const match = trimmed.match(/(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/)
  if (!match) return null

  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1) return null
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day > maxDay) return null

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[\s()（）[\]【】\-·>›/]+/g, '')
}

function resolveCategory(
  kind: TransactionKind,
  categoryPath: string | null | undefined,
  catalog: readonly CategoryEntry[],
): CategoryEntry | null {
  if (kind === 'transfer') return null

  const candidates = catalog.filter((c) => c.kind === kind)
  if (candidates.length === 0) return null

  const raw = categoryPath?.trim()
  if (raw) {
    // 1. 直接匹配 ID
    const byId = candidates.find((c) => c.id === raw)
    if (byId) return byId

    // 2. 拆分 "父 > 子" / "父 › 子" / "父/子"
    const parts = raw
      .split(/\s*[>›/—-]\s*/)
      .map((p) => p.trim())
      .filter(Boolean)

    if (parts.length >= 2) {
      const parentPart = normalizeToken(parts[0]!)
      const childPart = normalizeToken(parts[parts.length - 1]!)
      const exactPair = candidates.find(
        (c) =>
          c.parentName !== null &&
          normalizeToken(c.parentName) === parentPart &&
          normalizeToken(c.name) === childPart,
      )
      if (exactPair) return exactPair
    }

    // 3. 精确匹配名称（优先二级子分类，其次一级分类）
    const targetName = normalizeToken(parts[parts.length - 1] ?? raw)
    const exactChild = candidates.find((c) => c.parentId !== null && normalizeToken(c.name) === targetName)
    if (exactChild) return exactChild

    const exactRoot = candidates.find((c) => c.parentId === null && normalizeToken(c.name) === targetName)
    if (exactRoot) return exactRoot

    // 4. 宽松包含匹配（子分类优先）
    const fuzzyChild = candidates.find(
      (c) =>
        c.parentId !== null &&
        (normalizeToken(c.name).includes(targetName) || targetName.includes(normalizeToken(c.name))),
    )
    if (fuzzyChild) return fuzzyChild

    if (parts.length >= 1) {
      const rootToken = normalizeToken(parts[0]!)
      const fuzzyRoot = candidates.find(
        (c) => c.parentId === null && normalizeToken(c.name) === rootToken,
      )
      if (fuzzyRoot) return fuzzyRoot
    }
  }

  // 5. 回退到对应方向的「其他」分类
  const fallbackOther =
    candidates.find((c) => c.seedKey === `${kind}.other`) ??
    candidates.find((c) => c.parentId === null && c.name === '其他') ??
    candidates.find((c) => c.name === '其他' || c.name === '其他收入')
  return fallbackOther ?? null
}

function matchAccountByName(
  query: string | null | undefined,
  accounts: readonly OcrAccountOption[],
): OcrAccountOption | null {
  const raw = query?.trim()
  if (!raw) return null

  const byId = accounts.find((a) => a.id === raw)
  if (byId) return byId

  const norm = normalizeToken(raw)
  if (!norm) return null

  const exact = accounts.find((a) => normalizeToken(a.name) === norm)
  if (exact) return exact

  // 银行尾号（4位数字）精确加权匹配
  const tailMatch = raw.match(/\d{4}/)
  if (tailMatch) {
    const byTail = accounts.find((a) => a.name.includes(tailMatch[0]!))
    if (byTail) return byTail
  }

  const includes = accounts.find((a) => {
    const accNorm = normalizeToken(a.name)
    return accNorm.length >= 2 && (norm.includes(accNorm) || accNorm.includes(norm))
  })
  if (includes) return includes

  return null
}

function matchAccountByPaymentChannel(
  paymentMethod: string | null | undefined,
  accounts: readonly OcrAccountOption[],
): OcrAccountOption | null {
  const raw = paymentMethod?.trim()
  if (!raw) return null

  // 先尝试按名字/尾号匹配（如用户自定义了“招商银行储蓄卡”或“招行8642”）
  const direct = matchAccountByName(raw, accounts)
  if (direct) return direct

  if (/微信|零钱|财付通/.test(raw)) {
    return (
      accounts.find((a) => a.seedKey === 'account.wechat') ??
      accounts.find((a) => a.name.includes('微信')) ??
      null
    )
  }

  if (/信用卡|贷记卡|白条/.test(raw)) {
    return (
      accounts.find((a) => a.seedKey === 'account.credit') ??
      accounts.find((a) => a.kind === 'credit') ??
      null
    )
  }

  if (/储蓄卡|借记卡|银行卡|银行/.test(raw)) {
    return (
      accounts.find((a) => a.seedKey === 'account.debit') ??
      accounts.find((a) => a.kind === 'debit') ??
      null
    )
  }

  if (/支付宝|余额宝|花呗/.test(raw)) {
    return (
      accounts.find((a) => a.seedKey === 'account.alipay') ??
      accounts.find((a) => a.name.includes('支付宝')) ??
      null
    )
  }

  if (/现金/.test(raw)) {
    return (
      accounts.find((a) => a.seedKey === 'account.cash') ??
      accounts.find((a) => a.kind === 'cash') ??
      null
    )
  }

  return null
}

function sanitizeNote(rawNote: string | null | undefined, merchant: string | null, item: string | null): string {
  const candidates = [rawNote, merchant && item ? `${merchant} · ${item}` : (merchant ?? item)]
  for (const candidate of candidates) {
    if (!candidate) continue
    const cleaned = candidate
      .replace(/\b[A-Za-z0-9_-]{16,}\b/g, '')
      .replace(/收钱码收款|二维码收款|商户单号/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s·—-]+|[\s·—-]+$/g, '')
      .trim()
    if (cleaned) return cleaned.slice(0, 60)
  }
  return ''
}

function formatYuanSimple(cents: number): string {
  return (cents / 100).toFixed(2)
}

export function buildOcrSummary(parsed: OcrTransactionParsedDto, saved: boolean): string {
  const prefix = saved ? '已记账' : '预览'
  const kindLabel = parsed.kind === 'expense' ? '支出' : parsed.kind === 'income' ? '收入' : '转账'
  const parts = [`${prefix}：${kindLabel} ¥${formatYuanSimple(parsed.amountCents)}`]

  if (parsed.kind === 'transfer') {
    parts.push(`${parsed.accountName ?? '未选'} → ${parsed.toAccountName ?? '未选'}`)
  } else {
    if (parsed.categoryName) parts.push(parsed.categoryName)
    if (parsed.accountName) parts.push(parsed.accountName)
  }

  const head = parts.join(' · ')
  return parsed.note ? `${head}（${parsed.note}）` : head
}

/** 将模型原始输出规范化并映射到当前账簿的真实分类与账户。 */
export function resolveOcrBill(
  raw: RawModelBill,
  ctx: OcrExtractionContext,
): OcrTransactionParsedDto {
  if (!raw.isBill) {
    throw new ApiError(
      422,
      raw.reason?.trim() || '未在文本中识别到有效账单信息，请确认截图内容后重试。',
      'ocr_parse_failed',
    )
  }

  const amountCents = parseAmountToCents(raw)
  if (amountCents === null) {
    throw new ApiError(422, '未能从账单文本中识别出有效金额。', 'ocr_parse_failed')
  }

  const kind: TransactionKind = raw.kind
  const modelDate = normalizeDateKey(raw.occurredOn)
  const occurredOn = ctx.overrideOccurredOn ?? modelDate ?? ctx.today
  const dateFallback = !ctx.overrideOccurredOn && modelDate === null

  const categoryCatalog = buildCategoryCatalog(ctx.categories)
  const category = resolveCategory(kind, raw.categoryPath, categoryCatalog)

  const overrideAccount = ctx.overrideAccountId
    ? ctx.accounts.find((a) => a.id === ctx.overrideAccountId) ?? null
    : null
  const defaultAccount = ctx.defaultAccountId
    ? ctx.accounts.find((a) => a.id === ctx.defaultAccountId) ?? null
    : null

  const account =
    overrideAccount ??
    matchAccountByName(raw.accountName, ctx.accounts) ??
    matchAccountByPaymentChannel(raw.paymentMethod, ctx.accounts) ??
    defaultAccount

  const toAccount =
    kind === 'transfer' ? matchAccountByName(raw.toAccountName, ctx.accounts) : null

  if (kind === 'transfer' && (!account || !toAccount || account.id === toAccount.id)) {
    throw new ApiError(
      422,
      '识别为转账，但无法同时确定两个不同的转出与转入账户，请在应用内手工核对。',
      'ocr_parse_failed',
    )
  }

  const merchant = raw.merchant?.trim() || null
  const item = raw.item?.trim() || null
  const paymentMethod = raw.paymentMethod?.trim() || null
  const note = sanitizeNote(raw.note, merchant, item)
  const confidence = typeof raw.confidence === 'number' ? raw.confidence : 0.85

  return {
    kind,
    amountCents,
    occurredOn,
    dateFallback,
    merchant,
    item,
    paymentMethod,
    categoryId: category?.id ?? null,
    categoryName: category ? (category.parentName ? `${category.parentName} › ${category.name}` : category.name) : null,
    accountId: account?.id ?? null,
    accountName: account?.name ?? null,
    toAccountId: toAccount?.id ?? null,
    toAccountName: toAccount?.name ?? null,
    note,
    confidence,
  }
}

/** 端到端执行：构造提示词 → 调用智谱 glm-4.7-flash → 校验映射。 */
export async function extractBillFromOcr(
  ctx: OcrExtractionContext,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<OcrTransactionParsedDto> {
  const messages = buildOcrBillMessages(ctx)
  const jsonText = await callZhipuJson({
    messages,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  })
  const raw = parseOcrModelJson(jsonText)
  return resolveOcrBill(raw, ctx)
}
