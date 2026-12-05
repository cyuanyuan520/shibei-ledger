import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { test } from 'node:test'
import { chromium, expect } from '@playwright/test'
import { PNG } from 'pngjs'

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

function colorAt(png, x, y) {
  const start = (png.width * y + x) * 4
  return [...png.data.subarray(start, start + 3)]
}

test('真实小票随原生滚动经过出纸口，机壳保持固定', { timeout: 45000 }, async () => {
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
    const slot = nav.locator('.nav-slot')
    const paper = page.locator('#day-2026-12-05 .receipt-paper')
    await expect(paper).toBeAttached()
    await page.evaluate(() => document.fonts.ready)

    await mkdir('node_modules/.cache/shibei-qa', { recursive: true })
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 844 })
      const outlet = await slot.boundingBox()
      const ticket = await paper.boundingBox()
      assert.ok(outlet.x < ticket.x && outlet.x + outlet.width > ticket.x + ticket.width)
      assert.ok(Math.abs(outlet.x + outlet.width / 2 - ticket.x - ticket.width / 2) <= 1)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      for (const control of await nav.locator('a, button').all()) {
        const { width, height } = await control.boundingBox()
        assert.ok(width >= 44 && height >= 44)
      }

      const x = Math.round(ticket.x + 8)
      const openingY = Math.round(outlet.y + 5)
      const lipY = Math.round(outlet.y + outlet.height - 2)
      // 先让相邻小票之间的空隙对准槽口，再将下方小票送过槽沿。
      await page.evaluate((distance) => window.scrollBy(0, distance), ticket.y - outlet.y - 10)
      const empty = PNG.sync.read(await page.screenshot())
      assert.ok(colorAt(empty, x, openingY).every((value) => value < 100))

      await page.mouse.move(width / 2, 400)
      await page.mouse.wheel(0, 85)
      await expect.poll(async () => (await paper.boundingBox()).y).toBeLessThan(outlet.y - 65)
      assert.deepEqual(await slot.boundingBox(), outlet)

      const file = width === 390 ? 'node_modules/.cache/shibei-qa/printer.png' : undefined
      const feeding = PNG.sync.read(await page.screenshot({ path: file }))
      assert.ok(colorAt(feeding, x, openingY).every((value) => value > 200))
      assert.deepEqual(colorAt(feeding, x, lipY), colorAt(empty, x, lipY))
      assert.ok(colorAt(feeding, x, lipY).every((value) => value < 125))

      await page.mouse.wheel(0, -85)
      await expect.poll(async () => (await paper.boundingBox()).y).toBeGreaterThan(outlet.y + 5)
      assert.deepEqual(await slot.boundingBox(), outlet)
    }

    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => window.scrollTo(0, 0))
    const touch = await context.newCDPSession(page)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 470 }] })
    for (const y of [445, 420, 395, 370]) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y }] })
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50)

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const end = await page.getByText('本页结束', { exact: false }).boundingBox()
    assert.ok(end.y + end.height < (await slot.boundingBox()).y)
  } finally {
    await browser.close()
  }
})
