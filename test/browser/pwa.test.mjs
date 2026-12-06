/** 只对生产静态预览和内存 API 运行，绝不连接真实数据库。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

test('PWA 离线重开、记账、同步和动画无障碍', { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const transactions = new Map()
  const account = { id: '11111111-1111-4111-8111-111111111111', name: '现金', kind: 'cash', icon: 'Wallet', initialBalanceCents: 10000, balanceCents: 10000, includeInNetWorth: true, sortOrder: 0, archived: false, transactionCount: 0 }
  const bank = { ...account, id: '33333333-3333-4333-8333-333333333333', name: '银行卡', initialBalanceCents: 0, balanceCents: 0, sortOrder: 1 }
  const category = { id: '22222222-2222-4222-8222-222222222222', name: '餐饮', kind: 'expense', parentId: null, icon: 'Utensils', sortOrder: 0, isSystem: false, archived: false }
  const errors = []
  const requests = []
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    requests.push(`${request.method()} ${url.pathname} ${request.postDataJSON()?.amountCents ?? ''}`)
    let value
    if (url.pathname === '/api/auth/session') value = { authenticated: true }
    else if (url.pathname === '/api/accounts') value = { accounts: [account, bank], netWorthCents: 10000 }
    else if (url.pathname === '/api/categories') value = { all: [category], tree: { expense: [{ ...category, children: [] }], income: [] } }
    else if (url.pathname === '/api/recurring/run') value = { rules: 0, created: 0, pending: false }
    else if (url.pathname === '/api/offline') value = { items: [...transactions.values()], next: null, timeZone: 'Asia/Shanghai' }
    else if (url.pathname === '/api/budgets') value = { month: url.searchParams.get('month'), overall: null, categories: [] }
    else if (url.pathname === '/api/transactions' && request.method() === 'POST') {
      const input = request.postDataJSON()
      if (!transactions.has(input.id)) transactions.set(input.id, {
        ...input, categoryName: input.categoryId ? '餐饮' : null, categoryIcon: input.categoryId ? 'Utensils' : null,
        parentCategoryId: null, parentCategoryName: null,
        accountName: [account, bank].find((row) => row.id === input.accountId)?.name ?? null,
        toAccountName: [account, bank].find((row) => row.id === input.toAccountId)?.name ?? null,
        recurringRuleId: null, createdAt: new Date().toISOString(),
      })
      value = { transaction: transactions.get(input.id) }
    } else if (url.pathname.startsWith('/api/transactions/') && request.method() === 'PATCH') {
      const id = url.pathname.split('/').at(-1)
      transactions.set(id, { ...transactions.get(id), ...request.postDataJSON() })
      value = { transaction: transactions.get(id) }
    } else if (url.pathname.startsWith('/api/transactions/') && request.method() === 'DELETE') {
      transactions.delete(url.pathname.split('/').at(-1)); value = { ok: true }
    } else if (url.pathname === '/api/health') value = { ready: true, database: 'ok', missingEnvVars: [], accessConfigured: true, authenticated: true }
    else if (url.pathname === '/api/recurring') value = { rules: [] }
    else throw new Error(`Unexpected API: ${request.method()} ${url.pathname}`)
    await route.fulfill({ json: value })
  })
  try {
    await page.goto(process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173')
    console.info('已打开生产预览')
    await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible()
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    })
    console.info('Service Worker 已接管')
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: '离线' })).toBeVisible()
    console.info('离线重开成功')
    await page.getByRole('button', { name: '记一笔', exact: true }).click()
    const grip = page.locator('[data-sheet-handle]')
    const sheet = page.locator('[data-slot="sheet-content"]')
    await expect(grip).toBeVisible()
    await expect.poll(() => page.getByRole('tablist', { name: '记账类型' }).evaluate((element) => {
      const last = element.querySelector('button:last-child')
      return Math.abs(element.getBoundingClientRect().right - last.getBoundingClientRect().right)
    })).toBeLessThanOrEqual(2)
    await grip.click({ trial: true })
    let box = await grip.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 18, { steps: 4 })
    await page.mouse.up()
    await expect(sheet).toBeVisible()
    await expect.poll(() => sheet.evaluate((element) => getComputedStyle(element).translate)).toMatch(/^(0(px)?( 0(px)?)?|none)$/)
    await grip.click({ trial: true })
    box = await grip.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 160, { steps: 5 })
    assert.equal(await sheet.evaluate((element) => element.style.translate), '0px 160px', '拖动应实时跟随手指')
    await page.mouse.up()
    await expect(sheet).toHaveCount(0)
    await page.getByRole('button', { name: '记一笔', exact: true }).click()
    await grip.click({ trial: true })
    for (const viewport of [{ width: 320, height: 667 }, { width: 390, height: 844 }, { width: 430, height: 932 }]) {
      await page.setViewportSize(viewport)
      const metrics = []
      for (const mode of ['支出', '收入', '转账']) {
        await page.getByRole('tab', { name: mode, exact: true }).click()
        metrics.push(await sheet.evaluate((element) => {
          const keyboard = element.querySelector('.number-pad').getBoundingClientRect()
          return { top: keyboard.top, height: keyboard.height, panelHeight: element.getBoundingClientRect().height }
        }))
      }
      for (const field of ['top', 'height', 'panelHeight']) {
        assert.ok(Math.max(...metrics.map((item) => item[field])) - Math.min(...metrics.map((item) => item[field])) <= 1,
          `${viewport.width}px 三种模式的键盘位置、高度及面板高度一致：${JSON.stringify(metrics)}`)
      }
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('tab', { name: '转账', exact: true }).click()
    await expect(sheet.locator('p').filter({ hasText: '转账需要选择转入账户。' })).toHaveCount(0)
    await page.getByRole('button', { name: '记下这笔', exact: true }).click()
    const blockedDialog = page.getByRole('dialog', { name: '还不能保存', exact: true })
    await expect(blockedDialog).toContainText('转账需要选择转入账户。')
    await blockedDialog.getByRole('button', { name: '知道了', exact: true }).click()
    await expect(blockedDialog).toHaveCount(0)
    await sheet.getByRole('button', { name: '转入账户：未选择', exact: true }).click()
    const incoming = page.getByRole('dialog', { name: '选择转入账户', exact: true })
    await expect(incoming.getByRole('button', { name: /现金/ })).toBeDisabled()
    await incoming.getByRole('button', { name: /银行卡/ }).click()
    await expect(sheet.getByRole('button', { name: '转入账户：银行卡', exact: true })).toBeVisible()
    await sheet.getByRole('button', { name: /^转出/ }).click()
    const outgoing = page.getByRole('dialog', { name: '选择转出账户', exact: true })
    await expect(outgoing.getByRole('button', { name: /银行卡/ })).toBeDisabled()
    await outgoing.getByRole('button', { name: /现金/ }).click()
    await page.getByRole('tab', { name: '支出', exact: true }).click()
    await page.getByRole('button', { name: '选择分类', exact: true }).click()
    await page.getByRole('button', { name: /餐饮/ }).click()
    await page.getByRole('button', { name: '直接记入「餐饮」' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '2', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '5', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '记下这笔', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: '1 笔待同步' })).toBeVisible()
    await page.reload()
    await page.getByRole('link', { name: '流水', exact: true }).click()
    await expect(page.getByRole('main')).toContainText('25.00')
    await page.getByRole('link', { name: '统计', exact: true }).click()
    await expect(page.getByRole('main')).toContainText('25.00')
    assert.equal(transactions.size, 0)
    await context.setOffline(false)
    await expect.poll(() => transactions.size, { timeout: 20000 }).toBe(1)
    await expect(page.getByRole('button', { name: '重试同步' })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('main')).toContainText('25.00')
    await page.getByRole('tab', { name: '收入', exact: true }).click()
    await expect(page.getByRole('tab', { name: '收入', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: '支出', exact: true }).click()
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      // 消费指数四行都不省略、不换行，数值与标签留在同一行。
      const rows = page.locator('[data-stats-indices] > li')
      await expect(rows).toHaveCount(4)
      const heights = await rows.evaluateAll((elements) => elements.map((element) =>
        element.querySelector('div')?.getBoundingClientRect().height ?? 0))
      assert.equal(new Set(heights).size, 1, `${width}px 消费指数四行同高`)
      assert.ok(heights[0] <= 26, `${width}px 消费指数保持一行`)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await mkdir('node_modules/.cache/shibei-qa', { recursive: true })
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0)
    await page.screenshot({ path: 'node_modules/.cache/shibei-qa/stats.png' })

    await page.getByRole('link', { name: '流水', exact: true }).click()
    await context.setOffline(true)
    await page.getByRole('main').getByRole('button', { name: /餐饮/ }).click()
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '退格，长按清空' }).click()
    await expect(page.getByLabel('金额 2 元', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '保存修改', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: '1 笔待同步' })).toBeVisible()
    await context.setOffline(false)
    await expect.poll(() => [...transactions.values()][0]?.amountCents, { timeout: 20000 }).toBe(200)
    await expect(page.getByRole('button', { name: '重试同步' })).toHaveCount(0)
    await context.setOffline(true)
    await page.getByRole('main').getByRole('button', { name: /餐饮/ }).click()
    await page.getByRole('button', { name: '删除这一笔', exact: true }).click()
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: '1 笔待同步' })).toBeVisible()
    await context.setOffline(false)
    await expect.poll(() => transactions.size, { timeout: 20000 }).toBe(0)
    await expect(page.getByRole('button', { name: '重试同步' })).toHaveCount(0)

    await context.setOffline(true)
    await page.getByRole('button', { name: '记一笔', exact: true }).click()
    await page.getByRole('tab', { name: '转账', exact: true }).click()
    await sheet.getByRole('button', { name: '转入账户：未选择', exact: true }).click()
    await page.getByRole('dialog', { name: '选择转入账户', exact: true }).getByRole('button', { name: /银行卡/ }).click()
    await sheet.getByRole('button', { name: '5', exact: true }).click()
    await sheet.getByRole('button', { name: '记下这笔', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: '1 笔待同步' })).toBeVisible()
    await context.setOffline(false)
    await expect.poll(() => transactions.size, { timeout: 20000 }).toBe(1)
    assert.equal([...transactions.values()][0].kind, 'transfer')
    assert.equal([...transactions.values()][0].accountId, account.id)
    assert.equal([...transactions.values()][0].toAccountId, bank.id)
    assert.equal([...transactions.values()][0].amountCents, 500)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('link', { name: '流水', exact: true }).click()
    await page.getByRole('link', { name: '统计', exact: true }).click()
    await expect(page.locator('main > div')).toHaveCount(1)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    assert.equal(overflow, false, '移动端不能横向溢出')
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === 'running').length)).toBe(0)
    assert.deepEqual(errors, [])
  } catch (error) {
    console.info('模拟接口请求', requests)
    console.info('本机同步诊断', await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('shibei-ledger')
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      const read = (table) => new Promise((resolve, reject) => {
        const request = db.transaction(table).objectStore(table).getAll()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      return { online: navigator.onLine, queue: await read('outbox'), meta: await read('meta'), status: [...document.querySelectorAll('[role="status"]')].map((element) => element.textContent) }
    }).catch(() => ({ unavailable: true })))
    throw error
  } finally { await browser.close() }
})
