/** 所有公开 API 由同一入口分发，静态路径优先，路径参数不读取查询字符串。 */
import accounts from './accounts/index.ts'
import account from './accounts/[id].ts'
import aiChannels from './ai-channels/index.ts'
import aiChannel from './ai-channels/[id].ts'
import testAiChannel from './ai-channels/test.ts'
import login from './auth/login.ts'
import logout from './auth/logout.ts'
import session from './auth/session.ts'
import budgets from './budgets/index.ts'
import budget from './budgets/[id].ts'
import categories from './categories/index.ts'
import category from './categories/[id].ts'
import cronRun from './cron/run.ts'
import exportData from './export.ts'
import health from './health.ts'
import offline from './offline.ts'
import recurring from './recurring/index.ts'
import recurringRule from './recurring/[id].ts'
import runRecurring from './recurring/run.ts'
import stats from './stats.ts'
import summary from './summary.ts'
import transactions from './transactions/index.ts'
import ocrTransaction from './transactions/ocr.ts'
import transaction from './transactions/[id].ts'
import { json, type ApiRequest, type ApiResponse, type Handler } from './_lib/http.ts'

const exactRoutes = new Map<string, Handler>([
  ['accounts', accounts],
  ['ai-channels', aiChannels],
  ['ai-channels/test', testAiChannel],
  ['auth/login', login],
  ['auth/logout', logout],
  ['auth/session', session],
  ['budgets', budgets],
  ['categories', categories],
  ['cron', cronRun],
  ['export', exportData],
  ['health', health],
  ['offline', offline],
  ['recurring', recurring],
  ['recurring/run', runRecurring],
  ['stats', stats],
  ['summary', summary],
  ['transactions', transactions],
  ['transactions/ocr', ocrTransaction],
])

const resourceRoutes = new Map<string, Handler>([
  ['accounts', account],
  ['ai-channels', aiChannel],
  ['budgets', budget],
  ['categories', category],
  ['recurring', recurringRule],
  ['transactions', transaction],
])

export interface ApiRoute {
  handler: Handler
  params: Record<string, string>
}

export function resolveApiRoute(url: string): ApiRoute | null {
  const pathname = url.split('?')[0] ?? ''
  if (!/^\/api(?:\/|$)/.test(pathname)) return null

  let segments: string[]
  try {
    segments = pathname.slice(4).split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
  if (segments.some((part) => part.startsWith('_') || part === '.' || part === '..' || /[/\\]/.test(part))) {
    return null
  }

  const exact = exactRoutes.get(segments.join('/'))
  if (exact) return { handler: exact, params: {} }

  if (segments.length !== 2) return null
  const resource = resourceRoutes.get(segments[0]!)
  if (!resource) return null
  return { handler: resource, params: { id: segments[1]! } }
}

/** 重复查询参数保留为数组，使请求校验与平台 helpers 的行为一致。 */
export function parseApiQuery(url: string): Record<string, string | string[]> {
  const search = url.indexOf('?')
  const params = new URLSearchParams(search < 0 ? '' : url.slice(search + 1))
  const query: Record<string, string | string[]> = Object.create(null)
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key)
    query[key] = values.length > 1 ? values : values[0]!
  }
  return query
}

export default async function apiHandler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const url = req.url ?? '/api'
  const route = resolveApiRoute(url)
  if (!route) {
    json(res, 404, { error: '接口不存在', code: 'not_found' })
    return
  }

  req.params = route.params
  req.query = parseApiQuery(url)
  await route.handler(req, res)
}
