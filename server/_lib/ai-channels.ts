/** AI 渠道数据库读取、脱敏映射与 OCR 账簿目录加载。 */
import { asc, eq, isNull } from 'drizzle-orm'
import { accounts, aiChannels, categories, type AiChannel } from '../../db/schema.ts'
import type { AiChannelDto } from '../../shared/contracts.ts'
import { maskApiKey } from './ai.ts'
import { db } from './db.ts'
import type { OcrAccountOption, OcrCategoryOption } from './ocr-bill.ts'

export function toAiChannelDto(row: AiChannel): AiChannelDto {
  return {
    id: row.id,
    name: row.name,
    protocol: row.protocol,
    baseUrl: row.baseUrl,
    apiKeyPreview: maskApiKey(row.apiKey),
    model: row.model,
    isActive: row.isActive,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
  }
}

export async function loadActiveAiChannel(): Promise<AiChannel | null> {
  const [channel] = await db()
    .select()
    .from(aiChannels)
    .where(eq(aiChannels.isActive, true))
    .limit(1)

  return channel ?? null
}

export async function loadActiveCatalog(): Promise<{
  categories: OcrCategoryOption[]
  accounts: OcrAccountOption[]
}> {
  const [catRows, accRows] = await Promise.all([
    db()
      .select({
        id: categories.id,
        name: categories.name,
        kind: categories.kind,
        parentId: categories.parentId,
        seedKey: categories.seedKey,
      })
      .from(categories)
      .where(isNull(categories.archivedAt))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
    db()
      .select({
        id: accounts.id,
        name: accounts.name,
        kind: accounts.kind,
        seedKey: accounts.seedKey,
      })
      .from(accounts)
      .where(isNull(accounts.archivedAt))
      .orderBy(asc(accounts.sortOrder), asc(accounts.name)),
  ])

  return { categories: catRows, accounts: accRows }
}
