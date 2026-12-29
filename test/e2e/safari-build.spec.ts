import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { serveFixtures } from '../fixtures.ts'
import { openEnginePage, startupErrors, waitForRegistration } from './startup.ts'

// Loading the Safari manifest in Chromium exercises the fallback for missing permissions.
const EXT = resolve('dist/safari')

let stop: () => Promise<void>
let base: string
let ctx: BrowserContext
let errors: string[]

const open = (path: string): Promise<Page> => openEnginePage(ctx, `${base}${path}`, errors)

// The tab closes on keydown, so the keyup that press() sends has no page left to land on.
const closeWithX = (page: Page) => page.keyboard.down('x').catch(() => {})

async function tabUrls(): Promise<(string | undefined)[]> {
  const [sw] = ctx.serviceWorkers()
  return await sw!.evaluate(async () => (await chrome.tabs.query({})).map(t => t.url))
}

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())
  ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  })
  errors = startupErrors(ctx)
  await waitForRegistration(ctx, 'safari')
})

test.afterAll(async () => {
  await ctx.close()
  await stop()
})

test('X reopens closed tabs, most recent first, without the sessions API', async () => {
  const [sw] = ctx.serviceWorkers()
  expect(await sw!.evaluate(() => typeof chrome.sessions)).toBe('undefined')

  const keep = await open('/tall')
  const first = await open('/links')
  const second = await open('/find')

  await first.bringToFront()
  await closeWithX(first)
  await second.bringToFront()
  await closeWithX(second)
  await expect.poll(tabUrls).toEqual(['about:blank', `${base}/tall`])

  await keep.bringToFront()
  await keep.keyboard.press('Shift+X')
  await expect.poll(tabUrls).toEqual(['about:blank', `${base}/tall`, `${base}/find`])

  await keep.bringToFront()
  await keep.keyboard.press('Shift+X')
  await expect.poll(tabUrls).toEqual([
    'about:blank',
    `${base}/tall`,
    `${base}/links`,
    `${base}/find`,
  ])

  await keep.bringToFront()
  await keep.keyboard.press('Shift+X')
  await expect.poll(tabUrls).toHaveLength(4)
})

test('an action the browser cannot run says so', async () => {
  const page = await open('/tall')
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-vimplug-ui]').length)).toBe(1)
  expect(await tabUrls()).not.toContain(`view-source:${base}/tall`)
  await page.close()
})

async function restoreWithX(page: Page, url: string): Promise<Page> {
  const reopened = ctx.waitForEvent('page')
  await page.keyboard.press('Shift+x')
  const restored = await reopened
  await expect(restored).toHaveURL(url)
  return restored
}

test('X restores a moved tab at its new position', async () => {
  const keep = await open('/tall?keep')
  const moved = await open('/links?moved')
  const pair = async () => (await tabUrls()).slice(-2)
  const order = [moved.url(), keep.url()]
  await moved.keyboard.press('Shift+Comma')
  await expect.poll(pair).toEqual(order)

  await moved.close()
  await keep.bringToFront()
  const restored = await restoreWithX(keep, moved.url())
  await expect.poll(pair).toEqual(order)
  await restored.close()
  await keep.close()
})

test('X keeps the order after closing and moving other tabs', async () => {
  const first = await open('/tall?a')
  const second = await open('/tall?b')
  const third = await open('/tall?c')
  const last = await open('/tall?d')
  await first.close()
  await last.keyboard.press('2')
  await last.keyboard.press('Shift+Comma')
  const order = [last.url(), second.url(), third.url()]
  const tail = async () => (await tabUrls()).slice(-3)
  await expect.poll(tail).toEqual(order)

  await second.close()
  const restored = await restoreWithX(last, second.url())
  await expect.poll(tail).toEqual(order)
  await restored.close()
  await third.close()
  await last.close()
})

test('W reopens the URL in a new window and closes the original tab', async () => {
  const page = await open('/links?window')
  const url = page.url()
  const [worker] = ctx.serviceWorkers()
  const windows = () => worker!.evaluate(async url =>
    (await chrome.tabs.query({})).filter(tab => tab.url === url).map(tab => tab.windowId), url)
  const original = await windows()
  expect(original).toHaveLength(1)

  const opened = ctx.waitForEvent('page')
  await page.keyboard.down('Shift')
  await page.keyboard.down('w')
  const replacement = await opened
  await expect(replacement).toHaveURL(url)
  await expect.poll(() => page.isClosed()).toBe(true)
  await expect.poll(windows).toHaveLength(1)
  expect(await windows()).not.toEqual(original)
  await replacement.close()
})

// The panels live in closed shadow roots, but the browser can read their labels.
async function panelLabels(page: Page): Promise<string[]> {
  const session = await ctx.newCDPSession(page)
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree')
    return nodes.flatMap(node => node.name?.value ?? [])
  } finally {
    await session.detach()
  }
}

test('b and B explain the Safari bookmark restriction without trapping the next key', async () => {
  const page = await open('/links')
  await page.keyboard.press('b')
  await expect.poll(() => panelLabels(page)).toContain('Safari does not provide access to bookmarks')
  await page.keyboard.press('Shift+t')
  await expect.poll(() => panelLabels(page)).toContain(page.url())
  await page.close()

  const other = await open('/links')
  await other.keyboard.press('Shift+b')
  await expect.poll(() => panelLabels(other)).toContain('Safari does not provide access to bookmarks')
  await other.keyboard.press('Shift+t')
  await expect.poll(() => panelLabels(other)).toContain(other.url())
  await other.close()
})

test('T finds a closed URL and restores only that tab at its old position', async () => {
  const keep = await open('/tall?anchor')
  const first = await open('/links?older')
  const last = await open('/find?newer')
  const end = await open('/tall?end')
  await first.close()
  await last.close()
  await keep.bringToFront()

  await keep.keyboard.press('Shift+t')
  await keep.keyboard.type(':closed older')
  await expect.poll(() => panelLabels(keep)).toContain(first.url())
  expect(await panelLabels(keep)).not.toContain(last.url())
  const reopened = ctx.waitForEvent('page')
  await keep.keyboard.press('Enter')
  const restored = await reopened
  await expect(restored).toHaveURL(first.url())
  await expect.poll(async () => (await tabUrls()).slice(-3)).toEqual([keep.url(), first.url(), end.url()])

  await keep.bringToFront()
  const other = await restoreWithX(keep, last.url())
  await other.close()
  await restored.close()
  await end.close()
  await keep.close()
})

test('T searches the closed URL without matching the panel instructions', async () => {
  const keep = await open('/tall?keep-open')
  const closed = await open('/find?recent')
  const other = await open('/tall?unrelated')
  await closed.close()
  await other.close()
  await keep.bringToFront()
  await keep.keyboard.press('Shift+t')
  await keep.keyboard.type(':closed recent')
  await expect.poll(() => panelLabels(keep)).toContain(closed.url())
  expect(await panelLabels(keep)).not.toContain(other.url())
  await keep.keyboard.type('zzzzz')
  await expect.poll(() => panelLabels(keep)).toContain('No matching closed tabs')
  await keep.close()
})

test('T restores a tab in the current window after the original window closes', async () => {
  const keep = await open('/tall?remaining')
  const [worker] = ctx.serviceWorkers()
  const url = `${base}/find?lost-window`
  const created = ctx.waitForEvent('page')
  await worker!.evaluate(async url => { await chrome.windows.create({ url }) }, url)
  const original = await created
  await original.waitForFunction(() => document.documentElement.dataset.vimplug === 'on')
  await original.close()

  await keep.bringToFront()
  await keep.keyboard.press('Shift+t')
  await keep.keyboard.type(':closed lost-window')
  await expect.poll(() => panelLabels(keep)).toContain(url)
  const reopened = ctx.waitForEvent('page')
  await keep.keyboard.press('Enter')
  const restored = await reopened
  await expect(restored).toHaveURL(url)
  const windows = await worker!.evaluate(async urls =>
    (await chrome.tabs.query({})).filter(t => urls.includes(t.url ?? '')).map(t => t.windowId),
    [url, keep.url()])
  expect(windows).toHaveLength(2)
  expect(windows[0]).toBe(windows[1])
  await restored.close()
  await keep.close()
})

test('X restores a tab at its new position after it moves between windows', async () => {
  const before = new Set(ctx.pages())
  const [worker] = ctx.serviceWorkers()
  try {
    const moved = await open('/links?between-windows')
    const keep = await open('/tall?source-window')
    const destination = `${base}/find?destination-window`
    const created = ctx.waitForEvent('page')
    await worker!.evaluate(async url => { await chrome.windows.create({ url }) }, destination)
    await expect(await created).toHaveURL(destination)

    const target = await worker!.evaluate(async ([url, destination]) => {
      const tabs = await chrome.tabs.query({})
      const id = tabs.find(t => t.url === url)!.id!
      const windowId = tabs.find(t => t.url === destination)!.windowId
      await chrome.tabs.move!(id, { windowId, index: 0 })
      return windowId
    }, [moved.url(), destination])
    const order = () => worker!.evaluate(async windowId =>
      (await chrome.tabs.query({ windowId })).map(t => t.url), target)
    const expected = [moved.url(), destination]
    await expect.poll(order).toEqual(expected)

    await moved.close()
    await keep.bringToFront()
    await restoreWithX(keep, moved.url())
    await expect.poll(order).toEqual(expected)
  } finally {
    await Promise.all(ctx.pages().filter(page => !before.has(page)).map(page => page.close()))
  }
})
