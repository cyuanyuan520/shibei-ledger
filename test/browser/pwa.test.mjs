/** 只对生产静态预览和内存 API 运行，绝不连接真实数据库。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

test('PWA 离线重开、记账、同步和动画无障碍', { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const transactions = new Map()
  const account = { id: '11111111-1111-4111-8111-111111111111', name: '现金', kind: 'cash', icon: 'Wallet', initialBalanceCents: 10000, balanceCents: 10000, includeInNetWorth: true, sortOrder: 0, archived: false, transactionCount: 0 }
  const category = { id: '22222222-2222-4222-8222-222222222222', name: '餐饮', kind: 'expense', parentId: null, icon: 'Utensils', sortOrder: 0, isSystem: false, archived: false }
  const errors = []
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    let value
    if (url.pathname === '/api/auth/session') value = { authenticated: true }
    else if (url.pathname === '/api/accounts') value = { accounts: [account], netWorthCents: 10000 }
    else if (url.pathname === '/api/categories') value = { all: [category], tree: { expense: [{ ...category, children: [] }], income: [] } }
    else if (url.pathname === '/api/recurring/run') value = { rules: 0, created: 0, pending: false }
    else if (url.pathname === '/api/offline') value = { items: [...transactions.values()], next: null, timeZone: 'Asia/Shanghai' }
    else if (url.pathname === '/api/budgets') value = { month: url.searchParams.get('month'), overall: null, categories: [] }
    else if (url.pathname === '/api/transactions' && request.method() === 'POST') {
      const input = request.postDataJSON()
      if (!transactions.has(input.id)) transactions.set(input.id, {
        ...input, categoryName: '餐饮', categoryIcon: 'Utensils', parentCategoryId: null, parentCategoryName: null,
        accountName: '现金', toAccountName: null, recurringRuleId: null, createdAt: new Date().toISOString(),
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
    await page.goto('http://127.0.0.1:4173')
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
    await expect.poll(() => transactions.size).toBe(1)
    await expect(page.getByRole('button', { name: '重试同步' })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('main')).toContainText('25.00')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('link', { name: '流水', exact: true }).click()
    await page.getByRole('link', { name: '统计', exact: true }).click()
    await expect(page.locator('main > div')).toHaveCount(1)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    assert.equal(overflow, false, '移动端不能横向溢出')
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})
