/**
 * 预置分类与账户。
 *
 * ── 关于 seedKey ──
 * 每一项除了显示名，还有一个**永不改变的稳定键**。
 * 原因很实际：用户把「餐饮」改名为「吃饭」后，如果 seed 按名字匹配，
 * 它会在表里找不到「餐饮」而**重新创建一个**，连同 10 个子目也按新父 id 重建 ——
 * 改一个名字换来 11 行幽灵数据，而用户完全无从解释。
 *
 * 职责分工因此很清楚：`seedKey` 是 seed 的唯一身份，`name` 是用户的展示字段。
 * 预置分类可以改名、可以归档，seed 只负责补齐缺失项与对齐图标/排序，
 * 绝不把用户的选择改回去。
 *
 * 键一旦发布就不能再改；键里的中文名变了没关系（那是显示名），
 * 但键本身是数据库里那行的身份。
 *
 * ── 关于取哪些分类 ──
 * 覆盖的是「钱实际花到哪儿、从哪儿来」，而不是账本科目表。判断标准：
 * 记账时能不能不假思索地选中。选不中就会退化成「其他」，
 * 而一个全是「其他」的账本没法做统计。
 *
 * ── 关于图标 ──
 * 只有一级分类带图标。账簿里一级是「科目」，二级是「子目」；
 * 图标标记科目，子目靠文字就够。给 80 个子目各挑一个图标看着热闹，
 * 实际是把视觉噪声翻倍 —— 与「简约而不简单」相悖。
 */

/** [显示名, 稳定键]。用元组而不是两个平行数组：长度不匹配在编译期就会暴露。 */
export type SeedEntry = readonly [name: string, key: string]

export interface SeedCategory {
  name: string
  key: string
  /** lucide 图标名。全部经 grep 校验过在 @lucide/vue 里真实存在。 */
  icon: string
  children: readonly SeedEntry[]
}

export interface SeedAccount {
  name: string
  kind: 'cash' | 'debit' | 'credit' | 'ewallet' | 'investment' | 'other'
  icon: string
  key: string
}

/** 支出科目：11 个一级，62 个子目 */
export const EXPENSE_CATEGORIES: readonly SeedCategory[] = [
  {
    name: '餐饮',
    key: 'expense.dining',
    icon: 'UtensilsCrossed',
    children: [
      ['早餐', 'breakfast'],
      ['午餐', 'lunch'],
      ['晚餐', 'dinner'],
      ['夜宵', 'lateNight'],
      ['外卖', 'takeout'],
      ['饮料', 'drinks'],
      ['零食', 'snacks'],
      ['水果', 'fruit'],
      ['聚餐', 'gathering'],
      ['烟酒', 'tobacco'],
    ],
  },
  {
    name: '交通',
    key: 'expense.transport',
    icon: 'Bus',
    children: [
      ['公交地铁', 'transit'],
      ['打车', 'taxi'],
      ['加油', 'fuel'],
      ['停车', 'parking'],
      ['高速', 'toll'],
      ['火车高铁', 'rail'],
      ['飞机', 'flight'],
      ['单车', 'bike'],
    ],
  },
  {
    name: '购物',
    key: 'expense.shopping',
    icon: 'ShoppingBag',
    children: [
      ['日用品', 'daily'],
      ['服饰', 'clothing'],
      ['数码', 'gadgets'],
      ['家居家电', 'home'],
      ['美妆', 'beauty'],
      ['宠物', 'pets'],
      ['图书', 'books'],
    ],
  },
  {
    name: '居住',
    key: 'expense.housing',
    icon: 'House',
    children: [
      ['房租', 'rent'],
      ['房贷', 'mortgage'],
      ['物业', 'property'],
      ['水电燃气', 'utilities'],
      ['宽带话费', 'telecom'],
      ['家政', 'housekeeping'],
      ['维修', 'repair'],
    ],
  },
  {
    name: '娱乐',
    key: 'expense.entertainment',
    icon: 'Gamepad2',
    children: [
      ['电影演出', 'shows'],
      ['游戏', 'games'],
      ['旅行', 'travel'],
      ['运动健身', 'fitness'],
      ['订阅会员', 'subscriptions'],
      ['展览', 'exhibitions'],
    ],
  },
  {
    name: '医疗',
    key: 'expense.medical',
    icon: 'Stethoscope',
    children: [
      ['门诊', 'clinic'],
      ['药品', 'pharmacy'],
      ['体检', 'checkup'],
      ['牙科', 'dental'],
      ['保险', 'insurance'],
    ],
  },
  {
    name: '学习',
    key: 'expense.education',
    icon: 'GraduationCap',
    children: [
      ['课程', 'courses'],
      ['书籍', 'books'],
      ['考试报名', 'exams'],
      ['工具软件', 'software'],
    ],
  },
  {
    name: '人情',
    key: 'expense.social',
    icon: 'Gift',
    children: [
      ['红包', 'redPacket'],
      ['礼物', 'gifts'],
      ['请客', 'treating'],
      ['孝敬父母', 'parents'],
      ['公益', 'charity'],
    ],
  },
  {
    name: '金融',
    key: 'expense.finance',
    icon: 'TrendingUp',
    children: [
      ['投资', 'investment'],
      ['理财', 'wealth'],
      ['手续费', 'fees'],
      ['利息', 'interest'],
      ['税费', 'tax'],
      ['罚款', 'fines'],
    ],
  },
  {
    name: '育儿',
    key: 'expense.parenting',
    icon: 'Baby',
    children: [
      ['奶粉', 'formula'],
      ['玩具', 'toys'],
      ['教育', 'education'],
      ['医疗', 'medical'],
    ],
  },
  // 一级即可直接选中：强迫用户在「其他」下面再建一个「其他支出」是纯负担
  { name: '其他', key: 'expense.other', icon: 'CircleEllipsis', children: [] },
]

/** 收入科目：5 个一级，18 个子目 */
export const INCOME_CATEGORIES: readonly SeedCategory[] = [
  {
    name: '工资',
    key: 'income.salary',
    icon: 'Wallet',
    children: [
      ['月薪', 'base'],
      ['奖金', 'bonus'],
      ['加班费', 'overtime'],
      ['补贴', 'allowance'],
    ],
  },
  {
    name: '经营',
    key: 'income.business',
    icon: 'Store',
    children: [
      ['营业收入', 'revenue'],
      ['副业', 'sideJob'],
      ['稿费', 'royalty'],
      ['劳务', 'labor'],
    ],
  },
  {
    name: '投资',
    key: 'income.investment',
    icon: 'ChartLine',
    children: [
      ['利息', 'interest'],
      ['分红', 'dividend'],
      ['基金收益', 'fund'],
      ['理财收益', 'wealth'],
    ],
  },
  {
    name: '人情',
    key: 'income.social',
    icon: 'HandCoins',
    children: [
      ['红包', 'redPacket'],
      ['礼金', 'giftMoney'],
      ['报销', 'reimbursement'],
    ],
  },
  {
    name: '其他',
    key: 'income.other',
    icon: 'PiggyBank',
    children: [
      ['退款', 'refund'],
      ['中奖', 'lottery'],
      ['其他收入', 'misc'],
    ],
  },
]

/** 预置账户：覆盖国内最常用的几条通道 */
export const ACCOUNTS: readonly SeedAccount[] = [
  { name: '现金', kind: 'cash', icon: 'Banknote', key: 'account.cash' },
  { name: '微信钱包', kind: 'ewallet', icon: 'MessageCircle', key: 'account.wechat' },
  { name: '支付宝', kind: 'ewallet', icon: 'Smartphone', key: 'account.alipay' },
  { name: '储蓄卡', kind: 'debit', icon: 'Landmark', key: 'account.debit' },
  { name: '信用卡', kind: 'credit', icon: 'CreditCard', key: 'account.credit' },
]

/** 子项的完整 seedKey = 父键 + '.' + 子键 */
export function childKey(rootKey: string, childKeyPart: string): string {
  return `${rootKey}.${childKeyPart}`
}
