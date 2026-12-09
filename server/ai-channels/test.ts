/** AI 渠道测试接口：使用用户输入的账单文本执行干跑解析，不写入流水。 */
import { eq } from 'drizzle-orm'
import { aiChannels } from '../../db/schema.ts'
import type { AiChannelTestResponse } from '../../shared/contracts.ts'
import type { AiChannelConfig } from '../_lib/ai.ts'
import { loadActiveCatalog } from '../_lib/ai-channels.ts'
import { db } from '../_lib/db.ts'
import { buildOcrSummary, extractBillFromOcr } from '../_lib/ocr-bill.ts'
import { todayInAppZone } from '../_lib/period.ts'
import { ApiError, json, parseBody, route } from '../_lib/route.ts'
import { aiChannelTestSchema } from '../_lib/validators.ts'

export default route({
  POST: async (req, res) => {
    const input = parseBody(req, aiChannelTestSchema)

    let channel: AiChannelConfig
    if (input.channelId) {
      const [saved] = await db()
        .select()
        .from(aiChannels)
        .where(eq(aiChannels.id, input.channelId))
        .limit(1)

      if (!saved) throw new ApiError(404, 'AI 渠道不存在', 'ai_channel_not_found')

      channel = {
        protocol: input.protocol ?? saved.protocol,
        baseUrl: input.baseUrl ?? saved.baseUrl,
        apiKey: input.apiKey ?? saved.apiKey,
        model: input.model ?? saved.model,
      }
    } else {
      channel = {
        protocol: input.protocol!,
        baseUrl: input.baseUrl!,
        apiKey: input.apiKey!,
        model: input.model!,
      }
    }

    const { categories, accounts } = await loadActiveCatalog()
    const today = todayInAppZone()
    const startedAt = Date.now()

    const parsed = await extractBillFromOcr(
      {
        ocrText: input.ocrText,
        today,
        categories,
        accounts,
      },
      { channel },
    )

    const payload: AiChannelTestResponse = {
      ok: true,
      parsed,
      summary: buildOcrSummary(parsed, false),
      durationMs: Date.now() - startedAt,
    }
    json(res, 200, payload)
  },
})
