/** iOS 快捷指令 OCR 自动记账接口：接收原始 OCR 文本，调用智谱 glm-4.7-flash 解析并落库。 */
import { asc, isNull } from 'drizzle-orm'
import type { OcrTransactionResponse } from '../../shared/contracts.ts'
import { accounts, categories, transactions } from '../../db/schema.ts'
import { readSession, verifyAccessKey } from '../_lib/auth.ts'
import { db } from '../_lib/db.ts'
import {
  buildOcrSummary,
  extractBillFromOcr,
  type OcrAccountOption,
  type OcrCategoryOption,
} from '../_lib/ocr-bill.ts'
import { todayInAppZone } from '../_lib/period.ts'
import { loadTransaction } from '../_lib/queries.ts'
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_lib/rate-limit.ts'
import { ApiError, json, parseBody, route, type ApiRequest, type ApiResponse } from '../_lib/route.ts'
import { ocrTransactionCreateSchema } from '../_lib/validators.ts'

function extractHeaderApiKey(req: ApiRequest): string | null {
  const authorization = req.headers.authorization
  if (typeof authorization === 'string') {
    const match = authorization.match(/^Bearer\s+(.+)$/i)
    if (match?.[1]?.trim()) return match[1].trim()
  }

  const headerKey = req.headers['x-api-key']
  const single = Array.isArray(headerKey) ? headerKey[0] : headerKey
  if (typeof single === 'string' && single.trim()) return single.trim()

  return null
}

/** 支持 Bearer / X-Api-Key（供 iOS 快捷指令）或已登录会话 Cookie。 */
async function authenticateOcrRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  const apiKey = extractHeaderApiKey(req)
  if (apiKey !== null) {
    assertLoginAllowed(req)
    const ok = await verifyAccessKey(apiKey)
    if (!ok) {
      recordLoginFailure(req)
      throw new ApiError(401, '访问密钥无效', 'unauthorized')
    }
    recordLoginSuccess(req)
    return
  }

  const session = await readSession(req, res)
  if (!session) {
    throw new ApiError(401, '需要先登录或携带有效的访问密钥', 'unauthorized')
  }
}

async function loadActiveCatalog(): Promise<{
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

export default route(
  {
    POST: async (req, res) => {
      await authenticateOcrRequest(req, res)

      // 兼容 iOS 快捷指令直接发送 text/plain 纯文本或标准 JSON 对象。
      if (typeof req.body === 'string') {
        req.body = { ocrText: req.body }
      }
      const input = parseBody(req, ocrTransactionCreateSchema)

      const { categories: activeCategories, accounts: activeAccounts } = await loadActiveCatalog()
      const today = todayInAppZone()

      const parsed = await extractBillFromOcr({
        ocrText: input.ocrText,
        today,
        categories: activeCategories,
        accounts: activeAccounts,
        overrideOccurredOn: input.occurredOn,
        overrideAccountId: input.accountId,
        defaultAccountId: input.defaultAccountId,
      })

      if (input.dryRun) {
        const payload: OcrTransactionResponse = {
          saved: false,
          transaction: null,
          parsed,
          summary: buildOcrSummary(parsed, false),
        }
        json(res, 200, payload)
        return
      }

      const [created] = await db()
        .insert(transactions)
        .values({
          id: input.id,
          kind: parsed.kind,
          amountCents: parsed.amountCents,
          occurredOn: parsed.occurredOn,
          categoryId: parsed.kind === 'transfer' ? null : parsed.categoryId,
          accountId: parsed.accountId,
          toAccountId: parsed.kind === 'transfer' ? parsed.toAccountId : null,
          note: parsed.note,
        })
        .onConflictDoNothing({ target: transactions.id })
        .returning({ id: transactions.id })

      if (!created && !input.id) {
        throw new ApiError(500, '账目写入失败', 'insert_failed')
      }

      const dto = await loadTransaction(created?.id ?? input.id!)
      if (!dto) {
        throw new ApiError(500, '账目写入失败', 'insert_failed')
      }

      console.info('[transactions:ocr]', {
        kind: parsed.kind,
        amountCents: parsed.amountCents,
        occurredOn: parsed.occurredOn,
        dateFallback: parsed.dateFallback,
        confidence: parsed.confidence,
        created: Boolean(created),
      })

      const payload: OcrTransactionResponse = {
        saved: true,
        transaction: dto,
        parsed,
        summary: buildOcrSummary(parsed, true),
      }
      json(res, created ? 201 : 200, payload)
    },
  },
  { auth: false, errorSummary: (message) => `记账失败：${message}` },
)
