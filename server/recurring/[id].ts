/** 周期规则更新与删除，数据库校验合并后的字段约束。 */
import { eq } from 'drizzle-orm'
import { recurringRules } from '../../db/schema.ts'
import { db, isCheckViolation, isReferenceViolation } from '../_lib/db.ts'
import { previousDay, todayInAppZone } from '../_lib/period.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { catchUpAfterRuleSave } from '../_lib/recurring.ts'
import { pathId, recurringUpdateSchema } from '../_lib/validators.ts'
import { loadRecurringRule } from './index.ts'

export default route({
  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, recurringUpdateSchema)

    // 仅更新请求明确提供的字段，不补默认值。
    const patch: Record<string, unknown> = { updatedAt: new Date() }
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) patch[key] = value
    }

    /* 开始日期提前时回退生成进度；唯一索引防重，已删除的周期账目可能重新生成。 */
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

    await catchUpAfterRuleSave(todayInAppZone())
    json(res, 200, { rule: await loadRecurringRule(id, todayInAppZone()) })
  },

  DELETE: async (req, res) => {
    const id = pathId(req)

    // 删除规则仅清空流水的来源引用，历史账目保留。
    const [deleted] = await db()
      .delete(recurringRules)
      .where(eq(recurringRules.id, id))
      .returning({ id: recurringRules.id })

    if (!deleted) throw new ApiError(404, '这条周期规则已经不存在了', 'recurring_not_found')

    json(res, 200, { ok: true })
  },
})
