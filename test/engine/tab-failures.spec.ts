import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.evaluate(() => {
    document.body.innerHTML = '<a href="https://page.example/">Page</a>'
    const roots: ShadowRoot[] = []
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init)
      roots.push(root)
      return root
    }
    const tab = { id: 7, title: 'Page', url: 'https://page.example/' }
    const event = { addListener() {} }
    Object.assign(window, {
      badge: () => roots.find(r => r.host.isConnected && r.querySelector('.badge'))
        ?.querySelector('.badge')?.textContent,
      chrome: {
        storage: { local: { get: async () => ({}) }, onChanged: event },
        runtime: {
          onMessage: event,
          sendMessage: async (msg: { type: string; active?: boolean }) => {
            if (msg.type === 'suggest') return { rows: [{ ...tab, kind: 'tab', tabId: tab.id }] }
            if (msg.type === 'listTabs') return { tabs: [tab] }
            if (msg.type === 'openUrl' && msg.active === false) throw new Error('Window closed')
            return { ok: false }
          },
        },
      },
    })
  })
  await page.addScriptTag({ path: 'dist/safari/content.js' })
  await page.waitForFunction(() => document.documentElement.dataset.vimplug === 'on')
})

const badge = (page: Page) => page.evaluate(() => (window as any).badge())

test('T reports a tab that closed after the list loaded', async ({ page }) => {
  await page.keyboard.press('Shift+T')
  await page.keyboard.press('Enter')
  expect(await badge(page)).toBe('Could not switch to this tab')
})

test('o reports a tab that closed after suggestions loaded', async ({ page }) => {
  await page.keyboard.press('o')
  await page.keyboard.press('Enter')
  expect(await badge(page)).toBe('Could not switch to this tab')
})

test('X reports a failed restore', async ({ page }) => {
  await page.keyboard.press('Shift+X')
  expect(await badge(page)).toBe('Could not reopen this tab')
})

test('O reports a failed new tab', async ({ page }) => {
  await page.keyboard.press('Shift+O')
  await page.keyboard.type('example.org')
  await page.keyboard.press('Enter')
  expect(await badge(page)).toBe('Could not open a new tab')
})

test('Option+f reports a rejected background tab request', async ({ page }) => {
  await page.keyboard.press('Alt+f')
  await page.keyboard.press('f')
  expect(await badge(page)).toBe('Could not open a new tab')
})
