/** AI 渠道列表与新建。同一时刻最多只有一个启用的渠道。 */
import { asc, desc, eq } from 'drizzle-orm'
import { aiChannels } from '../../db/schema.ts'
import type { AiChannelsResponse } from '../../shared/contracts.ts'
import { toAiChannelDto } from '../_lib/ai-channels.ts'
import { db } from '../_lib/db.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { aiChannelCreateSchema } from '../_lib/validators.ts'

export default route({
  GET: async (_req, res) => {
    const rows = await db()
      .select()
      .from(aiChannels)
      .orderBy(desc(aiChannels.isActive), asc(aiChannels.createdAt))

    const payload: AiChannelsResponse = {
      channels: rows.map(toAiChannelDto),
    }
    json(res, 200, payload)
  },

  POST: async (req, res) => {
    const input = parseBody(req, aiChannelCreateSchema)

    let shouldActivate = input.isActive
    if (shouldActivate === undefined) {
      const [existingActive] = await db()
        .select({ id: aiChannels.id })
        .from(aiChannels)
        .where(eq(aiChannels.isActive, true))
        .limit(1)
      shouldActivate = !existingActive
    }

    const now = new Date()
    let created: typeof aiChannels.$inferSelect | undefined

    if (shouldActivate) {
      const [, inserted] = await db().batch([
        db().update(aiChannels).set({ isActive: false, updatedAt: now }).where(eq(aiChannels.isActive, true)),
        db()
          .insert(aiChannels)
          .values({
            name: input.name,
            protocol: input.protocol,
            baseUrl: input.baseUrl,
            apiKey: input.apiKey,
            model: input.model,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          })
          .returning(),
      ])
      created = inserted[0]
    } else {
      const [inserted] = await db()
        .insert(aiChannels)
        .values({
          name: input.name,
          protocol: input.protocol,
          baseUrl: input.baseUrl,
          apiKey: input.apiKey,
          model: input.model,
          isActive: false,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
      created = inserted
    }

    if (!created) throw new ApiError(500, 'AI 渠道创建失败', 'insert_failed')

    json(res, 201, { channel: toAiChannelDto(created) })
  },
})
