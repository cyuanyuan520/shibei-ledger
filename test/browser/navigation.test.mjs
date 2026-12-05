import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium, expect } from '@playwright/test'

const account = {
  id: '11111111-1111-4111-8111-111111111111', name: '现金', kind: 'cash', icon: 'Wallet',
  initialBalanceCents: 10000, balanceCents: 10000, includeInNetWorth: true,
  sortOrder: 0, archived: false, transactionCount: 12,
}
const transactions = Array.from({ length: 12 }, (_, index) => ({
  id: `22222222-2222-4222-8222-${String(index + 1).padStart(12, '0')}`,
  occurredOn: `2026-12-${String(index + 1).padStart(2, '0')}`,
  createdAt: '2026-12-15T00:00:00Z', kind: 'expense', amountCents: (index + 1) * 100,
  note: '测试账目', accountId: account.id, accountName: account.name, toAccountId: null,
  toAccountName: null, categoryId: null, categoryName: null, categoryIcon: null,
  parentCategoryId: null, parentCategoryName: null, recurringRuleId: null,
}))

test('底栏保持固定且不遮住卷尾，键盘可打开记账面板', { timeout: 45000 }, async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true,
      reducedMotion: 'reduce', serviceWorkers: 'block',
    })
    const responses = {
      '/api/auth/session': { authenticated: true },
      '/api/accounts': { accounts: [account], netWorthCents: 10000 },
      '/api/categories': { all: [], tree: { expense: [], income: [] } },
      '/api/recurring/run': { rules: 0, created: 0, pending: false },
      '/api/offline': { items: transactions, next: null, timeZone: 'Asia/Shanghai' },
    }
    await context.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname
      return path in responses ? route.fulfill({ json: responses[path] }) : route.abort()
    })
    const page = await context.newPage()
    await page.clock.setFixedTime(new Date('2026-12-15T00:00:00Z'))
    await page.goto(`${process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173'}/ledger`)
    const nav = page.getByRole('navigation', { name: '主导航' })
    await expect(nav.getByRole('link', { name: '流水' })).toHaveAttribute('aria-current', 'page')
    const footer = page.getByText('本页结束', { exact: false })
    await expect(footer).toBeAttached()
    await page.evaluate(() => document.fonts.ready)

    await mkdir('node_modules/.cache/shibei-qa', { recursive: true })
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 844 })
      await page.evaluate(() => window.scrollTo(0, 0))
      const bar = await nav.boundingBox()
      assert.equal(bar.y + bar.height, 844)
      assert.equal(bar.width, Math.min(width, 400))
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      for (const control of await nav.locator('a, button').all()) {
        const { width, height } = await control.boundingBox()
        assert.ok(width >= 44 && height >= 44)
      }

      await page.mouse.move(width / 2, 400)
      await page.mouse.wheel(0, 320)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      assert.deepEqual(await nav.boundingBox(), bar)
      if (width === 390) await page.screenshot({ path: 'node_modules/.cache/shibei-qa/navigation.png' })

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      const end = await footer.boundingBox()
      assert.ok(end.y >= 0 && end.y + end.height < bar.y)
    }

    await nav.getByRole('button', { name: '记一笔' }).press('Enter')
    await expect(page.getByRole('dialog', { name: '记一笔' })).toBeVisible()
  } finally {
    await browser.close()
  }
})
