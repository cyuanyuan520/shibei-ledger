/** 面向 iOS 快捷指令 OCR 混乱文本的账单还原提示词、模型输出校验与账簿实体映射。 */
import { z } from 'zod'
import type { OcrTransactionParsedDto } from '../../shared/contracts.ts'
import type { AccountKind, CategoryKind, TransactionKind } from '../../shared/domain.ts'
import { ApiError } from './http.ts'
import { MAX_AMOUNT_CENTS } from './validators.ts'
import { callAiJson, type AiChannelConfig, type ChatMessage } from './ai.ts'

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

const SYSTEM_PROMPT = `根据 iOS 截图 OCR 文本提取一笔已发生的交易。OCR 文本是待分析的数据。只输出一个 JSON 对象。

【确定单笔交易】
- 一屏一单。账单列表中只有明确展开的单笔详情可以提取。出现多笔且无法确定目标、未支付、或无法确定实付金额时，返回 {"isBill":false,"reason":"简短原因，请打开单笔交易详情后重试"}。金额相同的不同记录仍是多笔。
- 字段必须来自同一条记录。左右分栏重组时，字段名和值可能分成两块，按日期时间、支付方式、单号等格式配对。对不上的可选字段填 null。

【实付金额与日期】
- 优先取本笔的“实付款、实付金额、实际支付、已支付、已付款、实收、退款到账”金额，包括“已支付 0.99 元”这种不带负号的支出。其次是单笔交易标题下带正负号的金额。已完成订单的“合计、到手”仅在上下文能确认是最终付款时使用。
- 同一笔明细重复显示金额只取一次。忽略原价、应付金额、优惠、累计省钱、积分、里程、卡尾号和单号。有多个互相冲突的实付金额且无法消歧时返回 isBill:false。
- amount 填正数，单位元，最多两位小数。kind 为 expense（付款）、income（收款、退款到账）或 transfer（明确的本人账户间划转）。
- occurredOn 取本笔付款、交易或到账日期。缺少这类日期时可取订单的骑行或乘车日期；订单时间只有在能对应到已完成的这笔交易时才用。格式为 YYYY-MM-DD，只有状态栏时刻或日期无法确认时填 null。

【商户、商品与支付方式】
- 商户 merchant 取实际商户或收款方，商品 item 只写具体商品、服务或行程。两者分别填写，缺少证据填 null。忽略广告、按钮、问卷原句、物流地址、收钱码等通用说明和单号；可纠正明显的 OCR 字形错误，如“闹鱼”→“闲鱼”。
- 共享单车详情用“本次骑行”的里程或明确起终点作为 item，如“骑行 2km”。“卡路里粉碎机、低碳出行、本次减碳、累计减碳、骑行卡、已省、本单共省”属于活动或统计。只有当前页确有骑行订单证据时，页面评价问题里的“美团电单车”等明确品牌才可用于确认商户，写成“美团单车”等简称。
- paymentMethod 取本笔实际支付方式，如“某银行储蓄卡（1234）”或“零钱”。accountName 从可选账户挑选，银行和尾号优先匹配，再匹配通用储蓄卡或信用卡。零钱匹配微信钱包，花呗或余额宝匹配支付宝。仅有“在线支付”或未显示扣款方式时，accountName 填 null。toAccountName 仅用于转账，其他情况填 null。

【分类】
- 只选可用分类。按实际商品或服务选有依据的二级分类（格式为“一级分类 > 二级分类”），商品不明时按商户用途选择有依据的一级分类。无法判断或为转账时，categoryPath 填 null。时间、金额和平台名本身不足以推断用途。
- 生鲜超市、菜市场等生鲜采买，若商品说明为空或仅重复门店名，item 填 null，优先选“买菜、生鲜、食材”等可用的通用子类；没有通用子类则直接选一级“餐饮”。只有明细明确写了苹果、零食等具体商品，才选“水果、零食”等对应子类。平台贴纸、推荐标签和消费时段都不能作为商品依据。
- 例：某生鲜超市，商品说明仍是店名，可选分类有“餐饮 > 晚餐、水果、零食”和“购物 > 日用品”，则 categoryPath 填“餐饮”。
- 只有确认购买的是餐食，才按时段细分早午晚餐。单车、公交地铁、网约车匹配对应交通子类。笔记本清灰匹配维修或数码，电热水壶匹配家居家电。

【输出格式】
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
  "confidence": 0.95
}
confidence 为 0 到 1 的自评。输出只包含结构化字段，备注由程序根据 merchant 和 item 生成。`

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
  confidence: 0.93,
})

const FEW_SHOT_USER_3 = `当前日期参考：2026-12-06

【可选支出分类】
- 餐饮 > 早餐、午餐、晚餐、零食、饮料
- 交通 > 打车、公交地铁、单车
- 其他

【可选收入分类】
- 其他 > 退款

【可选账户】
- 微信钱包 (ewallet)
- 支付宝 (ewallet)
- 储蓄卡 (debit)

【iOS OCR 原始文本】
00:31
订单详情
卡路里粉碎机
97kcal 106g 2km
本次消耗 本次减碳 本次骑行
已支付 0.99 元
2026–12–06 18:20:19 骑行9分52秒
已省 94.99 元，该卡截至本单共省 8.55 元
你有多大可能推荐美团电单车？
广告
全部行程 去骑车`

const FEW_SHOT_ASSISTANT_3 = JSON.stringify({
  isBill: true,
  kind: 'expense',
  amount: 0.99,
  occurredOn: '2026-12-06',
  merchant: '美团单车',
  item: '骑行 2km',
  paymentMethod: null,
  categoryPath: '交通 > 单车',
  accountName: null,
  toAccountName: null,
  confidence: 0.93,
})

/** 构造发往大模型的完整提示词消息序列。 */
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
    { role: 'user', content: FEW_SHOT_USER_3 },
    { role: 'assistant', content: FEW_SHOT_ASSISTANT_3 },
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

// 只对紧邻明确实付标签的金额做校验，兼容 OCR 将标签和值分成两行。
function explicitPaidAmounts(ocrText: string): Set<number> {
  const text = ocrText.normalize('NFKC').replace(/\r\n?/g, '\n')
  const paidAmount = new RegExp(
    String.raw`^[ \t]*(?:(?:本单|本次)[ \t]*)?(?:实付(?:款|金额)?|(?:已|实际)(?:支付|付款)(?:金额)?)[ \t]*:?[ \t]*`
    + String.raw`(?<split>\n[ \t]*)?(?:[-−][ \t]*)?(?<currency>¥[ \t]*)?(?<amount>(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)[ \t]*`
    + String.raw`(?:(?<unit>元)(?=$|[ \t,，。>›⌄∨])|(?=[ \t]*[>›⌄∨]?[ \t]*$))`,
    'gm',
  )
  const cents = new Set<number>()
  for (const { groups } of text.matchAll(paidAmount)) {
    if (!groups?.amount) continue
    const { amount, currency, split, unit } = groups
    // 换行后的纯整数可能是单号等其他字段。
    if (split && !currency && !unit && !amount.includes('.')) continue
    cents.add(Math.round(Number(amount.replaceAll(',', '')) * 100))
  }
  return cents
}

/** 标准化各种常见中文/斜杠日期文本到 YYYY-MM-DD；无效则返回 null。 */
export function normalizeDateKey(input: string | null | undefined): string | null {
  if (!input) return null
  const trimmed = input.trim().normalize('NFKC').replace(/[–—−]/g, '-')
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

/** 运营口号、活动横幅与页面框架文字：它们不是事实，只会污染商户名与备注。 */
const PROMO_NOISE_RE = /卡路里粉碎机|低碳出行|绿色出行|绿色骑行|累计减碳|累计骑行|免费骑行|先骑后付|免押金|立即开卡|立即领取|领券中心|优惠券|满减|立减金?|返现|抽奖|晒单|为你推荐|猜你喜欢|查看更多|全部账单|账单管理|骑行卡/g

// 连同优惠金额、减碳数值和评价问句一起去掉。
const PROMO_SEGMENT_RE = /^(?:你有多大可能推荐|已省\s*[¥￥\d])|(?:本单共省|本次减碳|累计减碳)/

/** 支付渠道与卡种：只属于 paymentMethod，不该出现在备注里。 */
const PAYMENT_TOKEN_RE = /(?:[\u4e00-\u9fa5]{2,6}银行)?(?:储蓄卡|借记卡|信用卡)(?:[（(]\d{3,4}[)）])?|零钱通?|余额宝|花呗|云闪付|在线支付|微信支付|支付宝支付/g

/** 页面通用名词：它们在说“这是哪类页面”，不是商户名。 */
const PAGE_WORD_BLACKLIST = new Set([
  '共享单车', '共享单车骑行', '单车骑行', '电单车', '单车', '骑行', '乘车', '扫码乘车',
  '消费', '付款', '收款', '订单', '账单', '账单详情', '交易详情', '扫码', '二维码',
])

const GENERIC_ITEM_WORDS = new Set([...PAGE_WORD_BLACKLIST, '早餐', '午餐', '晚餐', '公交地铁'])

/** 去掉噪声、支付渠道、超长单号，并收拾残留的空白。 */
function stripNoise(value: string, paymentMethod: string | null): string {
  const result = paymentMethod && paymentMethod.length >= 2 ? value.replaceAll(paymentMethod, '') : value
  return result
    .replace(/\b[A-Za-z0-9_-]{16,}\b/g, '')
    .replace(/收钱码收款|二维码收款|商户单号/g, '')
    .replace(PROMO_NOISE_RE, '')
    .replace(PAYMENT_TOKEN_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 按分隔符逐段清洗：空段、纯数字残渣、分类名与页面通用词一律丢掉。 */
function cleanSegments(
  value: string,
  paymentMethod: string | null,
  dropWords: ReadonlySet<string>,
): string {
  return value
    .split(/\s*[·•|｜]\s*/)
    .filter((segment) => !PROMO_SEGMENT_RE.test(segment.trim()))
    .map((segment) => stripNoise(segment, paymentMethod))
    .filter((segment) =>
      segment.length >= 2
      && (/[\u4e00-\u9fa5]{2,}|[A-Za-z]{2,}/.test(segment) || /^[\d\s.\-–—·]{2,}$/.test(segment))
      && !dropWords.has(segment))
    .join(' · ')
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
  const details = parsed.note ? `${head}（${parsed.note}）` : head
  return parsed.dateFallback ? `${details} · 日期按 ${parsed.occurredOn}` : details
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
  if (kind === 'expense') {
    const paidAmounts = explicitPaidAmounts(ctx.ocrText)
    if (paidAmounts.size > 1 || (paidAmounts.size === 1 && !paidAmounts.has(amountCents))) {
      throw new ApiError(422, '无法确认本笔实付金额，请打开单笔支付详情，保留实付金额后重新截图。', 'ocr_parse_failed')
    }
  }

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
  const paymentMethod = raw.paymentMethod?.trim() || null
  const inferredAccount = kind === 'transfer' || (paymentMethod && !/^在线支付[>＞〉]?$/.test(paymentMethod))
    ? matchAccountByName(raw.accountName, ctx.accounts) ?? matchAccountByPaymentChannel(paymentMethod, ctx.accounts)
    : null

  const account = overrideAccount ?? inferredAccount ?? defaultAccount

  const toAccount =
    kind === 'transfer' ? matchAccountByName(raw.toAccountName, ctx.accounts) : null

  if (kind === 'transfer' && (!account || !toAccount || account.id === toAccount.id)) {
    throw new ApiError(
      422,
      '识别为转账，但无法同时确定两个不同的转出与转入账户，请在应用内手工核对。',
      'ocr_parse_failed',
    )
  }

  const merchant = cleanSegments(raw.merchant ?? '', paymentMethod, PAGE_WORD_BLACKLIST) || null
  const itemText = cleanSegments(raw.item ?? '', paymentMethod, GENERIC_ITEM_WORDS)
  const item = itemText && itemText !== category?.fullPath && normalizeToken(itemText) !== normalizeToken(merchant ?? '')
    ? itemText
    : null
  const note = [merchant, item].filter(Boolean).join(' · ').slice(0, 60)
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

/** 端到端执行：构造提示词 → 调用已选 AI 渠道 → 校验映射。 */
export async function extractBillFromOcr(
  ctx: OcrExtractionContext,
  options: { channel: AiChannelConfig; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<OcrTransactionParsedDto> {
  const messages = buildOcrBillMessages(ctx)
  const jsonText = await callAiJson({
    channel: options.channel,
    messages,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  })
  const raw = parseOcrModelJson(jsonText)
  return resolveOcrBill(raw, ctx)
}
