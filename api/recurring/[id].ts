/**
 * /api/recurring/:id —— 改与删。
 *
 * ── 为什么这里要专门翻译数据库报错 ──
 *
 * 更新的字段可以单独出现，而规则各字段之间**互相有约束**：
 * 「每月重复必须知道几号」「结束日期不能早于开始日期」「转账必须两个不同账户」。
 * 这些约束在数据库里（CHECK + 复合外键）是必须的 —— 它们要挡住的正是
 * 绕过应用层的直接写入。但它们的报错是一句 SQLSTATE，用户看不懂。
 *
 * 更糟的是**不翻译**的后果：一条「每月 / 没给几号」的规则能存进去，
 * 而补生成时 `dayOfMonth ?? startsOn 的日` 会静默地把它理解成
 * 「每月 startsOn 那天」—— 用户以为自己没选日期，界面上却出现了一个日期。
 */
import { eq } from 'drizzle-orm'
import { recurringRules } from '../../db/schema.ts'
import { db, isCheckViolation, isReferenceViolation } from '../_lib/db.ts'
import { previousDay, todayInAppZone } from '../_lib/period.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { pathId, recurringUpdateSchema } from '../_lib/validators.ts'
import { loadRecurringRule } from './index.ts'

export default route({
  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, recurringUpdateSchema)

    // 只写「确实出现在请求里」的字段。
    // 不能写成 { ...input } 之后再补默认值 —— 那会让
    // 「只想改金额」的请求顺手把 dayOfMonth 清成 null。
    const patch: Record<string, unknown> = { updatedAt: new Date() }
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) patch[key] = value
    }

    /*
     * ★ 开始日期改早时，水位线要一起退回去。
     *
     * 水位线「只进不退」是补生成不重复也不丢账的基础，但它有一个副作用：
     * 用户把「开始」从今天改成半年前时，那半年**永远不会被补出来** ——
     * 水位线已经停在今天了，而 `planFor` 只补水位线之后的。
     *
     * 这是静默的：用户看到保存成功、看到「已生成 2 笔」不变，
     * 而规则自己说的是从半年前开始。规则与流水因此互相矛盾。
     *
     * 退回到新开始日期的前一天，下一次补生成就会从新起点重新枚举；
     * 已经生成过的那些天由 `txn_recurring_unique` 部分唯一索引 +
     * `onConflictDoNothing` 跳过，不会重复。
     *
     * 代价：如果用户删掉了某笔由这条规则生成的账，改早开始日期会让它回来。
     * 这是可接受的 —— 规则说那段时期每月都发生，而账本里没有，
     * 本来自相矛盾。
     */
    if (input.startsOn !== undefined) {
      const [existing] = await db()
        .select({ lastGeneratedOn: recurringRules.lastGeneratedOn })
        .from(recurringRules)
        .where(eq(recurringRules.id, id))

      if (!existing) throw new ApiError(404, '这条周期规则已经不存在了', 'recurring_not_found')

      if (existing.lastGeneratedOn !== null && input.startsOn < existing.lastGeneratedOn) {
        patch.lastGeneratedOn = previousDay(input.startsOn)
      }
    }

    const updated = await db()
      .update(recurringRules)
      .set(patch)
      .where(eq(recurringRules.id, id))
      .returning({ id: recurringRules.id })
      .catch((err: unknown) => {
        if (isCheckViolation(err)) {
          throw new ApiError(
            400,
            '这条规则不完整：每月重复要选几号，每周重复要选星期几，结束日期不能早于开始日期。',
            'invalid_schedule',
          )
        }
        if (isReferenceViolation(err)) {
          throw new ApiError(400, '分类或账户不存在，或分类与收支类型不匹配', 'kind_mismatch')
        }
        throw err
      })

    if (!updated[0]) throw new ApiError(404, '这条周期规则已经不存在了', 'recurring_not_found')

    json(res, 200, { rule: await loadRecurringRule(id, todayInAppZone()) })
  },

  DELETE: async (req, res) => {
    const id = pathId(req)

    // 删规则不删账：`transactions.recurring_rule_id` 是 `on delete set null`。
    // 已经生成的流水是真实发生过的钱 —— 规则下个月不适用了，
    // 不代表上个月的房租没交。
    const [deleted] = await db()
      .delete(recurringRules)
      .where(eq(recurringRules.id, id))
      .returning({ id: recurringRules.id })

    if (!deleted) throw new ApiError(404, '这条周期规则已经不存在了', 'recurring_not_found')

    json(res, 200, { ok: true })
  },
})
