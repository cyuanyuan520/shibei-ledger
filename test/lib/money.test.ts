/**
 * 金额解析与格式化。
 *
 * 这是整个应用里最值得单测的一块：钱是整数分，而用户输入的是「元」，
 * 中间那次转换一旦出错，错的是**账目本身**，而且错得很安静 ——
 * 屏幕上照样显示一个像模像样的 ¥数字。
 *
 * 这一块此前完全没有测试覆盖。
 */
import { describe, expect, test } from 'vitest'
import {
  AMOUNT_PLACEHOLDER,
  centsToInputValue,
  formatSignedYuan,
  formatYuan,
  formatYuanWithSymbol,
  parseYuanToCents,
  sanitizeAmountInput,
} from '@/lib/money'

describe('parseYuanToCents', () => {
  test('常规输入', () => {
    expect(parseYuanToCents('32')).toBe(3200)
    expect(parseYuanToCents('32.5')).toBe(3250)
    expect(parseYuanToCents('32.50')).toBe(3250)
    expect(parseYuanToCents('0.01')).toBe(1)
    expect(parseYuanToCents('0')).toBe(0)
  })

  test('接受千位分隔符与货币符号（用户从别处粘贴过来时常见）', () => {
    expect(parseYuanToCents('1,234.56')).toBe(123456)
    expect(parseYuanToCents('¥12.30')).toBe(1230)
    expect(parseYuanToCents(' 12.30 ')).toBe(1230)
  })

  test('接受全角数字与全角句点 —— 中文输入法下极容易打出来', () => {
    // 这条不是吹毛求疵：全角「３２．５」在手机上出现的频率远高于想象，
    // 拒绝它的代价是用户以为这个输入框坏了。
    expect(parseYuanToCents('３２．５')).toBe(3250)
    expect(parseYuanToCents('１２')).toBe(1200)
  })

  test('超过两位小数直接拒绝，而不是悄悄四舍五入', () => {
    // 记账软件不该替用户改数字。0.005 元四舍五入成 0.01 或 0.00 都是错的，
    // 因为用户按下的是三个数字而屏幕上会变成两个。
    expect(parseYuanToCents('1.005')).toBeNull()
    expect(parseYuanToCents('1.234')).toBeNull()
  })

  test('空与残缺输入返回 null，而不是 0', () => {
    // 这一点很关键：`null` 表示「还不能解析」，`0` 表示「金额是零」。
    // 把它们混为一谈的话，用户清空输入框会得到一笔 ¥0.00 的账。
    expect(parseYuanToCents('')).toBeNull()
    expect(parseYuanToCents('   ')).toBeNull()
    expect(parseYuanToCents('-')).toBeNull()
    expect(parseYuanToCents('.')).toBeNull()
    expect(parseYuanToCents('-.')).toBeNull()
    expect(parseYuanToCents('abc')).toBeNull()
    expect(parseYuanToCents('1.2.3')).toBeNull()
  })

  test('负数（信用卡欠款、退款场景）', () => {
    expect(parseYuanToCents('-32.50')).toBe(-3250)
    expect(parseYuanToCents('-0.01')).toBe(-1)
  })

  test('超出安全整数范围时返回 null，而不是一个悄悄变形的数', () => {
    expect(parseYuanToCents('99999999999999999999')).toBeNull()
  })
})

describe('sanitizeAmountInput', () => {
  test('只保留数字与小数点', () => {
    expect(sanitizeAmountInput('12a3')).toBe('123')
    expect(sanitizeAmountInput('¥12.30')).toBe('12.30')
  })

  test('最多一个小数点，第二个之后全部丢弃', () => {
    expect(sanitizeAmountInput('1.2.3')).toBe('1.23')
    expect(sanitizeAmountInput('1..2')).toBe('1.2')
  })

  test('最多两位小数', () => {
    expect(sanitizeAmountInput('1.23456')).toBe('1.23')
  })

  test('最多 9 位整数', () => {
    // 9 位整数是服务端校验的上限（约 10 亿元），这里提前截住，
    // 免得用户打了半天才在提交时被拒。
    expect(sanitizeAmountInput('1234567890')).toBe('123456789')
    expect(sanitizeAmountInput('12345678901.23')).toBe('123456789.23')
  })

  test('全角输入被归一化', () => {
    expect(sanitizeAmountInput('１２．３')).toBe('12.3')
  })

  test('保留结尾的小数点 —— 用户正在打小数部分', () => {
    // 去掉它会让「32.」变成「32」，光标看起来跳了一下，
    // 而用户接下来打的数字会跑到整数位上去。
    expect(sanitizeAmountInput('32.')).toBe('32.')
  })
})

describe('格式化', () => {
  test('formatYuan 带千位分隔与两位小数', () => {
    expect(formatYuan(328050)).toBe('3,280.50')
    expect(formatYuan(0)).toBe('0.00')
    expect(formatYuan(1)).toBe('0.01')
  })

  test('formatYuan 取绝对值 —— 符号由调用方决定', () => {
    expect(formatYuan(-3200)).toBe('32.00')
  })

  test('formatSignedYuan 用 U+2212 而不是 ASCII 连字符', () => {
    // 减号比连字符更长也更居中。等宽列里两种符号的宽度不同，
    // 混用会让小数点对不齐 —— 而那正是这一列存在的意义。
    expect(formatSignedYuan(-3250)).toBe('\u221232.50')
    expect(formatSignedYuan(3250)).toBe('+32.50')
    expect(formatSignedYuan(-3250)).not.toContain('-')
  })

  test('formatYuanWithSymbol', () => {
    expect(formatYuanWithSymbol(172100)).toBe('¥1,721.00')
    expect(formatYuanWithSymbol(-10400)).toBe('\u2212¥104.00')
  })

  test('占位符是等宽字体里唯一对齐的中性空值', () => {
    expect(AMOUNT_PLACEHOLDER).toBe('—')
    expect(AMOUNT_PLACEHOLDER).not.toBe('-')
  })
})

describe('centsToInputValue', () => {
  test('从存储值回填到输入框时是裸数字，不带千位分隔符', () => {
    // 回填的是「可继续编辑的裸串」：带逗号的话用户一按退格就删到了逗号上。
    expect(centsToInputValue(328050)).toBe('3280.50')
    expect(centsToInputValue(5)).toBe('0.05')
    expect(centsToInputValue(0)).toBe('0.00')
    expect(centsToInputValue(-3250)).toBe('-32.50')
  })

  test('与 parseYuanToCents 往返一致', () => {
    for (const cents of [0, 1, 99, 100, 3250, 328050, -3250, 99_999_999_999]) {
      expect(parseYuanToCents(centsToInputValue(cents))).toBe(cents)
    }
  })
})
