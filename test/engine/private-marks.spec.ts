import { test, expect } from '@playwright/test'
import { serveFixtures } from './harness.ts'

test('private marks never read or overwrite a regular mark', async ({ page }) => {
  const { base, stop } = await serveFixtures()
  try {
    await page.goto(`${base}/tall`)
    await page.evaluate(() => {
      const saved = new Map<string, unknown>()
      const event = { addListener() {} }
      const local = { 'mark:global:A': { url: location.href, x: 0, y: 350 } }
      Object.assign(window, {
        local,
        chrome: {
          runtime: {
            onMessage: event,
            sendMessage: async (msg: { type: string; key: string; position: unknown }) => {
              if (msg.type === 'getDsl') return { incognito: true }
              if (msg.type === 'savePrivateMark') saved.set(msg.key, msg.position)
              if (msg.type === 'getPrivateMark') return { position: saved.get(msg.key) }
              return { ok: true }
            },
          },
          storage: {
            local: {
              get: async () => local,
              set: async (items: object) => Object.assign(local, items),
            },
            onChanged: event,
          },
        },
      })
    })
    await page.addScriptTag({ path: 'dist/safari/content.js' })
    await page.waitForFunction(() => document.documentElement.dataset.vimplug === 'on')
    await page.keyboard.press('`')
    await page.keyboard.press('Shift+a')
    expect(await page.evaluate(() => scrollY)).toBe(0)
    await page.evaluate(() => scrollTo(0, 750))
    await page.keyboard.press('Shift+m')
    await page.keyboard.press('Shift+a')
    await page.keyboard.press('Shift+m')
    await page.keyboard.press('b')
    await page.evaluate(() => scrollTo(0, 0))
    await page.keyboard.press('`')
    await page.keyboard.press('Shift+a')
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(750)
    await page.evaluate(() => scrollTo(0, 0))
    await page.keyboard.type('`b')
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(750)
    expect(await page.evaluate(() => (window as any).local)).toEqual({
      'mark:global:A': { url: `${base}/tall`, x: 0, y: 350 },
    })
  } finally {
    await stop()
  }
})

test('failed startup cannot expose local marks or find history even when the private flag is false', async ({ page }) => {
  const { base, stop } = await serveFixtures()
  try {
    await page.goto(`${base}/tall`)
    await page.evaluate(() => {
      const access: string[] = []
      const event = { addListener() {} }
      Object.assign(window, {
        access,
        chrome: {
          extension: { inIncognitoContext: false },
          runtime: {
            onMessage: event,
            sendMessage: async (msg: { type: string }) => {
              if (msg.type === 'getDsl') throw new Error('Background unavailable')
              return { ok: false }
            },
          },
          storage: {
            local: {
              get: async (key: string) => {
                access.push(key)
                return {}
              },
              set: async (items: object) => { access.push(...Object.keys(items)) },
            },
            onChanged: event,
          },
        },
      })
    })
    await page.addScriptTag({ path: 'dist/safari/content.js' })
    await page.waitForFunction(() => document.documentElement.dataset.vimplug === 'on')
    await page.keyboard.press('Shift+m')
    await page.keyboard.press('Shift+a')
    await page.keyboard.press('`')
    await page.keyboard.press('Shift+a')
    await page.keyboard.type('/private phrase')
    await page.keyboard.press('Enter')
    expect(await page.evaluate(() => (window as any).access)).toEqual([])
  } finally {
    await stop()
  }
})
