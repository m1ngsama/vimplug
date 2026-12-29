import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.evaluate(() => {
    const pending = new Map<string, (rows: unknown) => void>()
    const event = { addListener() {} }
    Object.assign(window, {
      chrome: {
        storage: { local: { get: async () => ({}) }, onChanged: event },
        runtime: {
          onMessage: event,
          sendMessage: async (msg: { type: string; query: string }) => {
            if (msg.type === 'suggest') return new Promise(resolve => pending.set(msg.query, resolve))
            if (msg.type === 'activateTab' || msg.type === 'openUrl') Object.assign(window, { picked: msg })
            return {}
          },
        },
      },
      reply(query: string, tabId: number) {
        const tab = { kind: 'tab', title: 'Page', url: 'https://page.example/', tabId }
        pending.get(query)!({ rows: [tab] })
      },
    })
  })
  await page.addScriptTag({ path: 'dist/safari/content.js' })
  await page.waitForFunction(() => document.documentElement.dataset.vimplug === 'on')
})

const reply = (page: Page, query: string, tabId: number) =>
  page.evaluate(({ query, tabId }) => (window as any).reply(query, tabId), { query, tabId })

test('o ignores an initial suggestion that arrives after the typed query', async ({ page }) => {
  await page.keyboard.press('o')
  await page.keyboard.press('a')
  await reply(page, 'a', 2)
  await reply(page, '', 1)
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => (window as any).picked)).toEqual({ type: 'activateTab', id: 2 })
})

test('O searches the new query if Enter precedes its suggestions', async ({ page }) => {
  await page.keyboard.press('Shift+O')
  await reply(page, '', 1)
  await page.keyboard.press('z')
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => (window as any).picked)).toMatchObject({
    type: 'openUrl',
    url: 'https://www.google.com/search?q=z',
  })
})
