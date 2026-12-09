/** 修改、切换启用与删除 AI 渠道。 */
import { eq } from 'drizzle-orm'
import { aiChannels } from '../../db/schema.ts'
import { toAiChannelDto } from '../_lib/ai-channels.ts'
import { db } from '../_lib/db.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { aiChannelUpdateSchema, pathId } from '../_lib/validators.ts'

export default route({
  PATCH: async (req, res) => {
    const id = pathId(req)
    const input = parseBody(req, aiChannelUpdateSchema)

    const [existing] = await db()
      .select({ id: aiChannels.id })
      .from(aiChannels)
      .where(eq(aiChannels.id, id))
      .limit(1)

    if (!existing) throw new ApiError(404, 'AI 渠道不存在', 'ai_channel_not_found')

    const now = new Date()
    const patch: Partial<typeof aiChannels.$inferInsert> = { updatedAt: now }
    if (input.name !== undefined) patch.name = input.name
    if (input.protocol !== undefined) patch.protocol = input.protocol
    if (input.baseUrl !== undefined) patch.baseUrl = input.baseUrl
    if (input.apiKey !== undefined) patch.apiKey = input.apiKey
    if (input.model !== undefined) patch.model = input.model
    if (input.isActive !== undefined) patch.isActive = input.isActive

    let updated: typeof aiChannels.$inferSelect | undefined

    if (input.isActive === true) {
      const [, rows] = await db().batch([
        db().update(aiChannels).set({ isActive: false, updatedAt: now }).where(eq(aiChannels.isActive, true)),
        db().update(aiChannels).set(patch).where(eq(aiChannels.id, id)).returning(),
      ])
      updated = rows[0]
    } else {
      const [row] = await db()
        .update(aiChannels)
        .set(patch)
        .where(eq(aiChannels.id, id))
        .returning()
      updated = row
    }

    if (!updated) throw new ApiError(404, 'AI 渠道不存在', 'ai_channel_not_found')

    json(res, 200, { channel: toAiChannelDto(updated) })
  },

  DELETE: async (req, res) => {
    const id = pathId(req)

    const [existing] = await db()
      .select({ id: aiChannels.id })
      .from(aiChannels)
      .where(eq(aiChannels.id, id))
      .limit(1)

    if (!existing) throw new ApiError(404, 'AI 渠道不存在', 'ai_channel_not_found')

    await db().delete(aiChannels).where(eq(aiChannels.id, id))
    json(res, 200, { ok: true })
  },
})
