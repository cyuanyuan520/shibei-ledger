/** 只读的全量账目分页；不受流水界面 1000 笔展示上限影响。 */
import { z } from 'zod'
import { loadOfflinePage } from './_lib/queries.ts'
import { json, parseQuery, route } from './_lib/route.ts'

const schema = z.object({ after: z.uuid().optional() })
export default route({
  GET: async (req, res) => {
    const { after } = parseQuery(req, schema)
    json(res, 200, {
      ...await loadOfflinePage(after),
      timeZone: process.env.APP_TIME_ZONE ?? 'Asia/Shanghai',
    })
  },
})
