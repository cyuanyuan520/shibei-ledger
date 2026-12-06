/** 消费指数：给当月支出做一次「体检」，每项给出数值、固定分档标签与一句点评。 */
import type { CategoryShareDto, TrendPointDto } from '@shared/contracts'
import { formatPercent } from '@/lib/statistics'

/** 单笔不超过 20 元的支出算作「拿铁」。 */
export const LATTE_MAX_CENTS = 2000

export interface IndexReading {
  /** 原始值：比例（0..1）或月数；无法计算时为 null */
  value: number | null
  /** 展示文本，无法计算时是「—」 */
  text: string
  /** 分档标签（统一两个字），无法计算时为 null */
  label: string | null
  /** 刻度条比例（0..1），无法计算时为 null */
  bar: number | null
}

export interface ConsumerIndices {
  engel: IndexReading
  hedonism: IndexReading
  latte: IndexReading
  survival: IndexReading
}

interface Tier {
  /** 达到这个值（含）即该档，按从高到低排列 */
  min: number
  label: string
}

/** 生存月数的刻度满格：12 个月已经算从容。 */
const SURVIVAL_SCALE_MONTHS = 12

const ENGEL_TIERS: readonly Tier[] = [
  { min: 0.6, label: '贫困' },
  { min: 0.5, label: '温饱' },
  { min: 0.4, label: '小康' },
  { min: 0.3, label: '富裕' },
  { min: 0, label: '富足' },
]

const HEDONISM_TIERS: readonly Tier[] = [
  { min: 0.4, label: '放纵' },
  { min: 0.25, label: '适中' },
  { min: 0.1, label: '克制' },
  { min: 0, label: '极简' },
]

const LATTE_TIERS: readonly Tier[] = [
  { min: 0.5, label: '琐碎' },
  { min: 0.3, label: '细碎' },
  { min: 0.15, label: '正常' },
  { min: 0, label: '整洁' },
]

const SURVIVAL_TIERS: readonly Tier[] = [
  { min: 12, label: '从容' },
  { min: 6, label: '充裕' },
  { min: 3, label: '稳妥' },
  { min: 1, label: '偏紧' },
  { min: 0, label: '告急' },
]

const NONE: IndexReading = { value: null, text: '—', label: null, bar: null }

function tierOf(value: number, tiers: readonly Tier[]): string {
  return (tiers.find((tier) => value >= tier.min) ?? tiers[tiers.length - 1]!).label
}

/** 占比类指数：分母为零时不可计算，界面显示「—」。 */
function shareReading(partCents: number, totalCents: number, tiers: readonly Tier[]): IndexReading {
  if (totalCents <= 0) return NONE
  const value = partCents / totalCents
  return { value, text: formatPercent(value), label: tierOf(value, tiers), bar: Math.min(1, value) }
}

/** 按一级分类名称取金额；用户改名后这个分类就不再计入对应指数。 */
function amountOfCategory(list: readonly CategoryShareDto[], names: readonly string[]): number {
  return list
    .filter((item) => names.includes(item.name.trim()))
    .reduce((sum, item) => sum + item.amountCents, 0)
}

/** 没设预算时的分母：有账目的已结束月份的月均支出。 */
export function fallbackMonthlyExpenseCents(trend: readonly TrendPointDto[], today: string): number | null {
  const currentMonth = today.slice(0, 7)
  const recorded = trend.filter((point) =>
    point.month < currentMonth && (point.expenseCents > 0 || point.incomeCents > 0))
  if (recorded.length === 0) return null
  return Math.round(recorded.reduce((sum, point) => sum + point.expenseCents, 0) / recorded.length)
}

function survivalReading(netWorthCents: number, denominatorCents: number | null): IndexReading {
  if (netWorthCents <= 0 || denominatorCents === null || denominatorCents <= 0) return NONE
  const value = netWorthCents / denominatorCents
  return {
    value,
    text: `${value.toFixed(1)} 个月`,
    label: tierOf(value, SURVIVAL_TIERS),
    bar: Math.min(1, value / SURVIVAL_SCALE_MONTHS),
  }
}

export function consumerIndices(input: {
  expenseCents: number
  smallExpenseCents: number
  expenseByCategory: readonly CategoryShareDto[]
  netWorthCents: number
  /** 当月总预算；null 表示没设 */
  budgetCents: number | null
  monthlyTrend: readonly TrendPointDto[]
  today: string
}): ConsumerIndices {
  const total = input.expenseCents
  const denominator = input.budgetCents !== null && input.budgetCents > 0
    ? input.budgetCents
    : fallbackMonthlyExpenseCents(input.monthlyTrend, input.today)

  return {
    engel: shareReading(amountOfCategory(input.expenseByCategory, ['餐饮']), total, ENGEL_TIERS),
    hedonism: shareReading(amountOfCategory(input.expenseByCategory, ['购物', '娱乐']), total, HEDONISM_TIERS),
    latte: shareReading(input.smallExpenseCents, total, LATTE_TIERS),
    survival: survivalReading(input.netWorthCents, denominator),
  }
}

interface Readings {
  engel: number | null
  hedonism: number | null
  latte: number | null
  survival: number | null
}

function readingsOf(indices: ConsumerIndices): Readings {
  return {
    engel: indices.engel.value,
    hedonism: indices.hedonism.value,
    latte: indices.latte.value,
    survival: indices.survival.value,
  }
}

/** 印章按固定优先级匹配，第一个命中的就是结果；没有支出数据时不盖章。 */
export function consumerPersona(indices: ConsumerIndices): string | null {
  const { engel, hedonism, latte, survival } = readingsOf(indices)
  if (engel === null) return null
  const fun = hedonism ?? 0
  const small = latte ?? 0
  const months = survival

  if (months !== null && months < 1) return '家徒四壁'
  if (fun >= 0.4 && months !== null && months < 3) return '精致穷'
  if (fun < 0.1 && small < 0.15 && engel >= 0.5) return '挂壁仔'
  if (fun >= 0.4 && small < 0.2) return '该省省该花花'
  if (small >= 0.5) return '人间碎钞机'
  if (engel >= 0.6) return '温饱边缘'
  if (fun >= 0.4) return '享乐偏高'
  if (fun < 0.1 && small < 0.15) return '极简消费'
  if (months !== null && months >= 6 && fun < 0.25) return '赛博仓鼠'
  if (months !== null && months >= 12) return '储备充裕'
  return '消费均衡'
}

/** 按当月笔数取模，同一份账单每次打开点评都一样。 */
function pick(options: readonly string[], seed: number): string {
  return options[Math.abs(seed) % options.length]!
}

const POOL_PENNILESS = [
  '账面存款已不足一个月开销，喜提家徒四壁认证，当下最紧要的不是研究怎么省，而是尽快回血。',
  '余粮见底，距离吃土只有一步之遥，本月建议开启省钱模式，非必要不掏钱。',
  '账上存款已经薄如蝉翼，接下来每一笔支出都值得多停顿三秒。',
]

const POOL_BROKE_CHIC = [
  '购物与娱乐花得痛快，但存款略显单薄，属于典型的表面体面、背地里余额偏紧。',
  '东西买痛快了，家底却在肉眼可见地缩水，快乐之余记得看一眼余额。',
  '非刚需支出占了大头，兜里余粮却不算厚，下个月可以考虑稍微踩一脚刹车。',
]

const POOL_HERMIT = [
  '几乎零娱乐、零零碎消费，预算全用来维持基本吃饭，把生活成本压到了极致。',
  '只要我躺平不乱花钱，消费主义就割不到我，账单朴素得像一份苦行宣言。',
  '剥离了一切非必要物欲，活着全靠一口饭撑着，自律程度令人敬佩。',
]

const POOL_CHEAP_SPEND = [
  '平时连 20 块以内的小零碎都舍不得买，转头在购物娱乐上出手毫不眨眼，主打一个该省省该花花。',
  '日常小钱抠得死死的，遇到心头好直接一笔到位，消费重心极其明确。',
  '拒绝一切无意义的零星损耗，把省下来的预算全砸在了真正让自己快乐的地方。',
]

const POOL_SHREDDER = [
  '从来没买过什么大件，但 20 元以下的小额支出积少成多，硬生生把预算碎成了渣。',
  '单笔看着都不贵，凑在一起却相当可观，属于无痛式花钱的典型代表。',
  '账单由大量小额零碎构成，没有大额冲动消费，只是小票拉得有点长。',
]

const POOL_ENGEL_LATTE = [
  '账单里大半是吃饭和 20 元以内的小零碎，按标准算在温饱边缘，但日子其实过得挺接地气。',
  '钱全化整为零进了肚子，恩格尔系数高得联合国看了都想发低保，好在每一分都吃进了嘴里。',
  '高频小额加上纯干饭结构，物欲全集中在了餐桌上。',
]

const POOL_ENGEL_SAVER = [
  '虽然按恩格尔系数被判在温饱边缘，但账面存款充裕，属于把钱都省在了吃饭以外的地方。',
  '表面上是标准贫困线，实际上兜里粮草充足，只是除了吃饭实在没什么别的物欲。',
  '消费结构高度聚焦在温饱上，省下来的钱都稳稳躺在了账户里。',
]

const POOL_HAMSTER = [
  '花钱未必能带来快乐，但看着账面存款稳稳撑起好几个月生活肯定可以。',
  '消费极其克制，余粮越囤越厚，抗风险能力已经跑赢了绝大多数人。',
  '进多出少、物欲极低，账面粮草充足，具备随时从容应对波动的底气。',
]

const POOL_COMFY_FUN = [
  '花在取悦自己上的钱不少，好在账面家底够厚，完全撑得起这份体面。',
  '享乐占比偏高，但存款足够从容，赚钱本就是为了花得理直气壮。',
]

const POOL_FUN_FOOD = [
  '吃饭占比极低，预算大头全流向了购物与娱乐，精神食粮明显比实体粮食更重要。',
  '饮食开销克制，把预算都留给了取悦自己，生活重心一目了然。',
]

const POOL_MINIMAL = [
  '几乎没有享乐消费，也不爱买零碎东西，账单干净得像一份极简宣言。',
  '物欲降到了极低水平，每一笔支出都精准落在刚需上。',
]

/** 常规月份：前半句讲消费特征，后半句评存款。 */
const FEATURE_ENGEL_HIGH = [
  '本月开销高度集中在饮食上',
  '账单里绝大部分都是吃饭钱',
]
const FEATURE_ENGEL_MID = [
  '本月超过一半的开销都花在了吃饭上',
  '饮食支出占据了本月账单的半壁江山',
]
const FEATURE_FUN = [
  '本月在购物与娱乐上出手颇为大方',
  '本月为愉悦自己投入了不少预算',
]
const FEATURE_LATTE = [
  '日常零碎开销略多，单笔金额虽小但频次不低',
  '小额消费频次偏高，细碎支出占了一定比例',
]
const FEATURE_FRUGAL = [
  '本月在非刚需消费上极为克制',
  '本月几乎没有在购物娱乐上多花冤枉钱',
]
const FEATURE_BALANCED = [
  '本月各项支出分布相对均衡，没有明显的偏科',
  '整体消费结构平稳，各项开支比例都在常规区间',
]

const SAVING_RICH = [
  '；账面存款极其充裕，大可从容按自己的节奏生活。',
  '；余粮厚实，完全具备长期从容应对波动的底气。',
]
const SAVING_GOOD = [
  '；好在存款充裕，整体节奏非常稳健。',
  '；家底够厚，当前财务状态相当健康。',
]
const SAVING_OK = [
  '；当前存款尚可，消费节奏仍在可控范围内。',
  '；兜里还有几个月的底气，按目前节奏走问题不大。',
]
const SAVING_TIGHT = [
  '；考虑到存款偏紧，接下来建议适当收一收手。',
  '；余粮不算宽裕，后续支出不妨多留几分克制。',
]
const SAVING_UNKNOWN = [
  '；设置月度预算后，就能顺便算出存款够花几个月。',
  '；暂未检测到预算或资产数据，补充后可解锁存款评估。',
]

function savingOf(months: number | null): readonly string[] {
  if (months === null) return SAVING_UNKNOWN
  if (months >= 12) return SAVING_RICH
  if (months >= 6) return SAVING_GOOD
  if (months >= 3) return SAVING_OK
  return SAVING_TIGHT
}

function featureOf({ engel, hedonism, latte }: Readings): readonly string[] {
  if (engel !== null && engel >= 0.6) return FEATURE_ENGEL_HIGH
  if (engel !== null && engel >= 0.5) return FEATURE_ENGEL_MID
  if (hedonism !== null && hedonism >= 0.4) return FEATURE_FUN
  if (latte !== null && latte >= 0.3) return FEATURE_LATTE
  if (hedonism !== null && hedonism < 0.1) return FEATURE_FRUGAL
  return FEATURE_BALANCED
}

/** 命中的专属情境优先；否则用「消费特征 + 存款评价」拼一句。 */
export function consumerComment(indices: ConsumerIndices, count: number): string | null {
  const readings = readingsOf(indices)
  if (readings.engel === null) return null
  const { engel, hedonism, latte, survival } = readings
  const fun = hedonism ?? 0
  const small = latte ?? 0
  const months = survival

  if (months !== null && months < 1) return pick(POOL_PENNILESS, count)
  if (fun >= 0.4 && months !== null && months < 3) return pick(POOL_BROKE_CHIC, count)
  if (fun < 0.1 && small < 0.15 && engel >= 0.5) return pick(POOL_HERMIT, count)
  if (fun >= 0.4 && small < 0.2) return pick(POOL_CHEAP_SPEND, count)
  if (small >= 0.5) return pick(POOL_SHREDDER, count)
  if (engel >= 0.6 && small >= 0.5) return pick(POOL_ENGEL_LATTE, count)
  if (engel >= 0.6 && months !== null && months >= 6) return pick(POOL_ENGEL_SAVER, count)
  if (months !== null && months >= 6 && fun < 0.25) return pick(POOL_HAMSTER, count)
  if (fun >= 0.4 && months !== null && months >= 6) return pick(POOL_COMFY_FUN, count)
  if (engel < 0.3 && fun >= 0.4) return pick(POOL_FUN_FOOD, count)
  if (fun < 0.1 && small < 0.15) return pick(POOL_MINIMAL, count)

  return `${pick(featureOf(readings), count)}${pick(savingOf(months), count)}`
}
