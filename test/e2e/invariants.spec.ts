import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { DEFAULT_DSL } from '../../src/shared/config.ts'
import { ACTIONS } from '../../src/shared/actions.ts'
import { serveFixtures } from '../fixtures.ts'
import { openEnginePage, startupErrors, waitForRegistration } from './startup.ts'

const EXT = resolve('dist/chrome')

let stop: () => Promise<void>
let base: string
let ctx: BrowserContext
let errors: string[]

const open = (path: string): Promise<Page> => openEnginePage(ctx, `${base}${path}`, errors)

async function activeTabUrl(): Promise<string> {
  const [sw] = ctx.serviceWorkers()
  return await sw!.evaluate(async () => {
    const tabs = await chrome.tabs.query({ active: true })
    return tabs[0]?.url ?? ''
  })
}

async function pressOverlay(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key)
  await page.waitForSelector('[data-vimplug-ui]', { state: 'attached' })
}

async function pressHint(page: Page, key: string): Promise<void> {
  const before = await page.evaluate(() => document.body.childElementCount)
  await page.keyboard.press(key)
  await page.waitForFunction(n => document.body.childElementCount > n, before)
}

async function setDsl(dsl: string): Promise<void> {
  const [sw] = ctx.serviceWorkers()
  await sw!.evaluate(async (src: string) => {
    await chrome.storage.local.set({ dsl: src })
  }, dsl)
  await new Promise(r => setTimeout(r, 500))
}

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())

  ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  })
  errors = startupErrors(ctx)
  await waitForRegistration(ctx, 'chrome')
})

test.afterAll(async () => {
  await ctx?.close()
  await stop()
})

test('j scrolls the page in normal mode', async () => {
  const page = await open('/tall')
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.close()
})

test('holding j scrolls continuously and stops when released', async () => {
  const page = await open('/tall')

  await page.keyboard.down('j')
  await page.waitForTimeout(500)
  const held = await page.evaluate(() => window.scrollY)
  expect(held).toBeGreaterThan(300)

  await page.keyboard.up('j')
  await page.waitForTimeout(300)
  const stopped = await page.evaluate(() => window.scrollY)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => window.scrollY)).toBe(stopped)

  await page.close()
})

test('holding j accelerates rather than moving at a fixed rate', async () => {
  const page = await open('/tall')
  await page.keyboard.down('j')

  await page.waitForTimeout(150)
  const early = await page.evaluate(() => window.scrollY)
  await page.waitForTimeout(400)
  const late = await page.evaluate(() => window.scrollY)
  await page.keyboard.up('j')

  const firstRate = early / 150
  const laterRate = (late - early) / 400
  expect(laterRate).toBeGreaterThan(firstRate * 1.2)
  await page.close()
})

test('gg returns to the top and G goes to the bottom', async () => {
  const page = await open('/tall')

  await page.keyboard.press('Shift+g')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(3000)

  await page.keyboard.press('g')
  await page.keyboard.press('g')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
})

test('a hint activates a control that only listens for pointer events', async () => {
  const page = await open('/pointer')
  await pressHint(page, 'f')
  await page.keyboard.press('f')
  await expect.poll(() => page.title()).toBe('pointer-seen')
  await page.close()
})

test('j scrolls the pane under focus, not the unscrollable document', async () => {
  const page = await open('/pane')
  await page.evaluate(() => document.getElementById('pane')!.focus())

  await page.keyboard.press('j')
  await expect
    .poll(() => page.evaluate(() => document.getElementById('pane')!.scrollTop))
    .toBeGreaterThan(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
})

test('a pane is found from the viewport centre when nothing has focus', async () => {
  const page = await open('/pane')
  await page.keyboard.press('j')
  await expect
    .poll(() => page.evaluate(() => document.getElementById('pane')!.scrollTop))
    .toBeGreaterThan(0)
  await page.close()
})

test('G reaches the bottom of the pane, not of the document', async () => {
  const page = await open('/pane')
  await page.evaluate(() => document.getElementById('pane')!.focus())
  await page.keyboard.press('Shift+g')
  await expect
    .poll(() => page.evaluate(() => document.getElementById('pane')!.scrollTop))
    .toBeGreaterThan(3000)
  await page.close()
})

test('a count multiplies a scroll: 5j goes five steps', async () => {
  const page = await open('/tall')
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(60)

  await page.evaluate(() => window.scrollTo(0, 0))
  await page.keyboard.press('5')
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300)
  await page.close()
})

test('a count is spent once and does not linger', async () => {
  const page = await open('/tall')
  await page.keyboard.press('3')
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(180)

  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(240)
  await page.close()
})

test('a bare 0 stays a binding rather than starting a count', async () => {
  const page = await open('/tall')
  await page.keyboard.press('0')
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(60)
  await page.close()
})

test('invariant 1: typing in a textarea does not scroll', async () => {
  const page = await open('/textarea')
  await page.focus('#t')
  await page.keyboard.type('jjjj')
  expect(await page.inputValue('#t')).toBe('jjjj')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
})

test('invariant 1: typing in a contenteditable does not scroll', async () => {
  const page = await open('/editable')
  await page.focus('#e')
  await page.keyboard.type('jjjj')
  expect(await page.textContent('#e')).toBe('jjjj')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
})

test('invariant 1: shadow DOM input is treated as editable', async () => {
  const page = await open('/shadow')
  await page.evaluate(() => {
    const host = document.getElementById('h')!
    host.attachShadow({ mode: 'open' }).innerHTML = '<input id="i">'
  })
  await page.evaluate(() => {
    const i = document.getElementById('h')!.shadowRoot!.getElementById('i') as HTMLInputElement
    i.focus()
  })
  await page.keyboard.type('jjjj')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
})

test('invariant 1: scrolling resumes after leaving the field', async () => {
  const page = await open('/textarea')
  await page.focus('#t')
  await page.keyboard.type('jj')
  await page.evaluate(() => (document.getElementById('t') as HTMLTextAreaElement).blur())
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.close()
})

test('invariant 2: unbound modifier combos reach the page', async () => {
  const page = await open('/cmdk')
  await page.keyboard.press('Meta+k')
  await expect.poll(() => page.textContent('#out')).toBe('page-saw-it')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
})

// press('H') sends shiftKey false, which no keyboard does: drive shifted keys as 'Shift+h'.
test('shift+k switches to the next tab through the background channel', async () => {
  const first = await open('/tall?1')
  const second = await open('/tall?2')
  await first.bringToFront()

  await expect.poll(activeTabUrl).toContain('?1')
  await first.keyboard.press('Shift+k')
  await expect.poll(activeTabUrl).toContain('?2')

  await first.close()
  await second.close()
})

test('shift+h goes back in history', async () => {
  const page = await open('/tall')
  await page.goto(`${base}/textarea`)
  await page.waitForFunction(() => document.documentElement.dataset.vimplug === 'on')
  expect(page.url()).toContain('/textarea')

  await page.keyboard.press('Shift+h')
  await expect.poll(() => page.url()).toContain('/tall')
  await page.close()
})

test('i suspends the engine until Esc', async () => {
  const page = await open('/tall')
  await page.keyboard.press('i')
  await page.keyboard.press('j')
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  await page.keyboard.press('Escape')
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.close()
})

test('gi focuses the first text field', async () => {
  const page = await open('/textarea')
  await page.keyboard.press('g')
  await page.keyboard.press('i')
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('t')
  await page.close()
})

test('d scrolls half a viewport', async () => {
  const page = await open('/tall')
  const half = await page.evaluate(() => window.innerHeight / 2)
  await page.keyboard.press('d')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(half - 5)
  await page.close()
})

test('f injects a hint overlay host', async () => {
  const page = await open('/links')
  const before = await page.evaluate(() => document.body.childElementCount)
  await page.keyboard.press('f')
  await expect.poll(() => page.evaluate(() => document.body.childElementCount)).toBe(before + 1)
  await page.keyboard.press('Escape')
  await page.close()
})

test('f then a label activates that element', async () => {
  const page = await open('/links')
  await pressHint(page, 'f')
  // Three targets over the default alphabet means single-character labels f, j, d.
  await page.keyboard.press('d')
  await expect.poll(() => page.title()).toBe('clicked')
  await page.close()
})

test('f then Escape leaves no overlay behind', async () => {
  const page = await open('/links')
  const before = await page.evaluate(() => document.body.childElementCount)
  await pressHint(page, 'f')
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => document.body.childElementCount)).toBe(before)
  await page.close()
})

test('hints stay put until acted on, they do not time out', async () => {
  const page = await open('/links')
  const before = await page.evaluate(() => document.body.childElementCount)

  await page.keyboard.press('f')
  await expect.poll(() => page.evaluate(() => document.body.childElementCount)).toBe(before + 1)

  await page.waitForTimeout(6000)
  expect(await page.evaluate(() => document.body.childElementCount)).toBe(before + 1)

  await page.keyboard.press('Escape')
  await page.close()
})

test('hints are retired by a scroll, which is what invalidates their positions', async () => {
  const page = await open('/links')
  const before = await page.evaluate(() => document.body.childElementCount)

  await page.keyboard.press('f')
  await expect.poll(() => page.evaluate(() => document.body.childElementCount)).toBe(before + 1)

  await page.mouse.wheel(0, 400)
  await expect.poll(() => page.evaluate(() => document.body.childElementCount)).toBe(before)
  await page.close()
})

test('invariant 1 holds for hint mode: f does not fire while typing', async () => {
  const page = await open('/textarea')
  await page.focus('#t')
  await page.keyboard.type('ffff')
  expect(await page.inputValue('#t')).toBe('ffff')
  expect(await page.evaluate(() => document.body.childElementCount)).toBe(1)
  await page.close()
})

test('? opens the help overlay and Esc closes it', async () => {
  const page = await open('/tall')
  const before = await page.evaluate(() => document.body.childElementCount)

  await page.keyboard.press('Shift+/')
  await expect.poll(() => page.evaluate(() => document.body.childElementCount)).toBe(before + 1)
  expect(
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.vimplugUi),
  ).toBe('')

  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => document.body.childElementCount)).toBe(before)
  await page.close()
})

test('typing in an overlay does not reach the engine', async () => {
  const page = await open('/tall')
  await pressOverlay(page, 'Shift+/')
  await page.keyboard.type('jjjj')
  await page.waitForTimeout(150)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.keyboard.press('Escape')
  await page.close()
})

test('o accepts spaces and searches (vimkey #26)', async () => {
  await setDsl(`${DEFAULT_DSL}\nset searchEngine = ${base}/search?q=%s`)
  const page = await open('/tall')

  await pressOverlay(page, 'o')
  await page.keyboard.type('hello world')
  await page.keyboard.press('Enter')

  await expect.poll(() => page.url()).toContain('q=hello%20world')
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('o navigates to a bare domain as a url', async () => {
  const page = await open('/tall')
  await pressOverlay(page, 'o')
  await page.keyboard.type(`127.0.0.1:${new URL(base).port}/textarea`)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.url()).toContain('/textarea')
  await page.close()
})

test('hints filter by link text (vimkey #16)', async () => {
  const page = await open('/links')
  await pressHint(page, 'f')
  // "t" narrows to two/three by text, "h" leaves only three, which fires at once.
  await page.keyboard.type('th')
  await expect.poll(() => page.title()).toBe('clicked')
  await page.close()
})

test('/ finds text and scrolls it into view (vimkey #24)', async () => {
  const page = await open('/find')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  await page.keyboard.press('/')
  await page.waitForTimeout(200)
  await page.keyboard.type('findmethistext')

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
  await page.keyboard.press('Escape')
  await page.close()
})

test('find leaves no element behind in the page tree', async () => {
  const page = await open('/find')
  const before = await page.evaluate(() => document.body.innerHTML.length)
  await page.keyboard.press('/')
  await page.waitForTimeout(200)
  await page.keyboard.type('findme')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  expect(await page.evaluate(() => document.body.innerHTML.length)).toBe(before)
  await page.close()
})

test('M sets a mark and ` returns to it', async () => {
  const page = await open('/tall')
  await page.evaluate(() => window.scrollTo(0, 1200))
  await page.keyboard.press('Shift+m')
  await page.keyboard.press('a')
  await page.waitForTimeout(200)

  await page.evaluate(() => window.scrollTo(0, 0))
  await page.keyboard.press('`')
  await page.keyboard.press('a')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1200)
  await page.close()
})

test('a mark waiting for a letter releases on a bad key', async () => {
  const page = await open('/tall')
  await page.keyboard.press('Shift+m')
  await page.keyboard.press('1')
  await page.keyboard.press('j')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.close()
})

test('v selects text and y yanks it', async () => {
  const page = await open('/find')
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })

  await page.keyboard.press('v')
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('l')
  expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBe(6)

  await page.keyboard.press('y')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toHaveLength(6)
  await page.close()
})

test('v then Escape clears the selection', async () => {
  const page = await open('/find')
  await page.keyboard.press('v')
  await page.keyboard.press('l')
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('')
  await page.close()
})

test('o suggests open tabs and switching to one activates it', async () => {
  const other = await open('/textarea')
  const page = await open('/tall')
  await page.bringToFront()

  await pressOverlay(page, 'o')
  await page.keyboard.type('textarea')
  await page.waitForTimeout(400)
  await page.keyboard.press('Enter')

  await expect.poll(activeTabUrl).toContain('/textarea')
  await page.close()
  await other.close()
})

test('T puts its panel up at once, before the tab list arrives', async () => {
  const page = await open('/tall')
  const shown = await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', code: 'KeyT', shiftKey: true }))
    return document.querySelector('[data-vimplug-ui]') !== null
  })
  expect(shown).toBe(true)
  await page.close()
})

test('o still opens a plain url when nothing matches', async () => {
  const page = await open('/tall')
  await pressOverlay(page, 'o')
  await page.keyboard.type(`127.0.0.1:${new URL(base).port}/find`)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.url()).toContain('/find')
  await page.close()
})

test('the command palette runs an action by name', async () => {
  const page = await open('/tall')
  await pressOverlay(page, 'Shift+;')
  await page.keyboard.type('half a page down')
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.close()
})

async function openOptions(): Promise<Page> {
  const [sw] = ctx.serviceWorkers()
  const id = new URL(sw!.url()).host
  const page = await ctx.newPage()
  await page.goto(`chrome-extension://${id}/options.html`)
  await page.waitForSelector('.cap')
  return page
}

test('the options page lists a keycap for every action', async () => {
  await setDsl(DEFAULT_DSL)
  const page = await openOptions()
  expect(await page.locator('.cap:not(.preview-cap)').count()).toBe(ACTIONS.length)
  expect(await page.locator('.cap', { hasText: 'j' }).first().textContent()).toBe('j')
  await expect(page.locator('.opt', { hasText: 'Sequence timeout' })).toHaveCount(0)
  await expect(page.locator('.opt input[type="number"]')).toHaveCount(2)
  await page.close()
})

test('Keys shows the binding that rebind and Clear edit', async () => {
  await setDsl(DEFAULT_DSL)
  const page = await openOptions()
  const row = page.locator('.row', { hasText: /Previous tab/ })
  const key = row.locator('.cap')
  await expect(key).toHaveText('gT')
  await key.click()
  await page.keyboard.press('a')
  await expect(key).toHaveText('a')
  await row.locator('.clear').click()
  await expect(key).toHaveText('J')
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await expect(page.locator('textarea')).toHaveValue(DEFAULT_DSL.replace('map gT prevTab\n', ''))
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('rebinding through the GUI preserves comments and unsupported configuration', async () => {
  const src = [
    '# a comment I wrote',
    'map j scrollDown',
    'map k scrollUp',
    'hmap j scrollUp',
    'cmap k scrollDown',
    'hunmap j',
    'cunmap k',
    'set sequenceTimeout = 250',
    'site a.com {',
    '  set sequenceTimeout = 500',
    '}',
    '',
  ].join('\n')
  await setDsl(src)
  const page = await openOptions()
  await expect(page.locator('.opt', { hasText: 'Sequence timeout' })).toHaveCount(0)
  await expect(page.locator('.opt input[type="number"]')).toHaveCount(2)

  await page.locator('.row', { hasText: 'Scroll down' }).locator('.cap').click()
  await page.keyboard.press('Shift+d')

  await expect
    .poll(() => page.locator('.row', { hasText: 'Scroll down' }).locator('.cap').textContent())
    .toBe('D')

  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await expect(page.locator('textarea')).toHaveValue(src.replace('map j scrollDown', 'map D scrollDown'))
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('a conflicting rebind names the current action and leaves the original map intact', async () => {
  const src = 'map j scrollDown\nmap k scrollUp'
  await setDsl(src)
  const page = await openOptions()
  const row = page.locator('.row', { hasText: 'Scroll down' })
  await row.locator('.cap').click()
  await page.keyboard.press('k')
  await expect(row.locator('.conflict')).toContainText('Scroll up')
  await page.keyboard.press('Escape')
  await expect(row.locator('.cap')).toHaveText('j')
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await expect(page.locator('textarea')).toHaveValue(src)
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('a shorter binding hidden by a sequence is flagged until a free key replaces it', async () => {
  await setDsl('map j scrollDown\nmap gg scrollToTop\nmap g scrollDown')
  const page = await openOptions()
  const row = page.locator('.row', { hasText: 'Scroll down' })
  await expect(row.locator('.conflict')).toContainText('gg')
  await row.locator('.cap').click()
  await page.keyboard.press('g')
  await expect(row.locator('.conflict')).toContainText('gg')
  await page.keyboard.press('q')
  await expect(row.locator('.conflict')).toHaveCount(0)
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await expect(page.locator('textarea')).toHaveValue('map j scrollDown\nmap gg scrollToTop\nmap q scrollDown')
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('the text editor checks inherited prefix conflicts in the active site block', async () => {
  const src = [
    'map gg scrollToTop',
    'site *.example.org {',
    '  map g scrollDown',
    '}',
    'site ok.example.org {',
    '  unmap gg',
    '}',
    'site off.example.org {',
    '  disable',
    '}',
  ].join('\n')
  await setDsl(src)
  const page = await openOptions()
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  const area = page.locator('textarea')
  const moveTo = (text: string) => area.evaluate((node, offset) => {
    const field = node as HTMLTextAreaElement
    field.focus()
    field.setSelectionRange(offset, offset)
  }, src.indexOf(text))
  await moveTo('scrollDown')
  await expect(page.locator('.conflict')).toContainText('*.example.org')
  await expect(page.locator('.conflict')).toContainText('gg')
  await moveTo('unmap')
  await expect(page.locator('.conflict')).toHaveCount(0)
  await moveTo('scrollDown')
  await expect(page.locator('.conflict')).toHaveCount(1)
  await moveTo('disable')
  await expect(page.locator('.conflict')).toHaveCount(0)
  await expect(area).toHaveValue(src)
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('a rebind made in the GUI reaches the page', async () => {
  await setDsl('map g scrollDown')
  const page = await open('/tall')
  await page.keyboard.press('g')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('the text view reports unsupported mode statements with line numbers', async () => {
  const src = [
    'map j scrollDown',
    'map k nonsenseAction',
    'hmap j scrollUp',
    'cmap k scrollDown',
    'hunmap j',
    'cunmap k',
    'site a.com {',
    '  nmap h scrollLeft',
    '  hmap h scrollRight',
    '  cmap l scrollLeft',
    '  hunmap h',
    '  cunmap l',
    '}',
    '',
  ].join('\n')
  await setDsl(src)
  const page = await openOptions()
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await expect(page.locator('.errors li')).toHaveText([
    'line 2unknown action: nonsenseAction',
    'line 3unknown statement: hmap',
    'line 4unknown statement: cmap',
    'line 5unknown statement: hunmap',
    'line 6unknown statement: cunmap',
    'line 9unknown statement: hmap',
    'line 10unknown statement: cmap',
    'line 11unknown statement: hunmap',
    'line 12unknown statement: cunmap',
  ])
  await expect(page.locator('textarea')).toHaveValue(src)
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('options save, import and export preserve unsupported statements verbatim', async () => {
  const src = [
    '# keep this configuration unchanged',
    'set sequenceTimeout = 250',
    'nmap j scrollDown',
    'hmap j scrollUp',
    'cmap k scrollDown',
    'hunmap j',
    'cunmap k',
    'site a.com {',
    '  hmap h scrollLeft',
    '  cmap l scrollRight',
    '  hunmap h',
    '  cunmap l',
    '  set sequenceTimeout = 500',
    '  set scrollStep = 120',
    '}',
    '',
  ].join('\n')
  await setDsl(DEFAULT_DSL)
  const page = await openOptions()
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await page.locator('textarea').fill(src)
  await page.locator('textarea').blur()
  await expect(page.locator('.status')).toHaveText('Saved')
  await page.reload()
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await expect(page.locator('textarea')).toHaveValue(src)

  const exported = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export to a file', exact: true }).click()
  const download = await exported
  expect(download.suggestedFilename()).toBe('vimplug.conf')
  const chunks: Buffer[] = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  expect(Buffer.concat(chunks).toString('utf8')).toBe(src)

  await page.getByRole('button', { name: 'Restore defaults', exact: true }).click()
  await expect(page.locator('textarea')).toHaveValue(DEFAULT_DSL)
  await page.locator('input[type="file"]').setInputFiles({
    name: 'vimplug.conf',
    mimeType: 'text/plain',
    buffer: Buffer.from(src),
  })
  await expect(page.locator('textarea')).toHaveValue(src)
  await page.reload()
  await page.locator('.tabs button', { hasText: 'Text' }).click()
  await expect(page.locator('textarea')).toHaveValue(src)
  await expect(page.locator('.errors li')).toHaveCount(8)
  await page.locator('.tabs button', { hasText: 'Keys' }).click()
  await expect(page.locator('.opt', { hasText: 'Sequence timeout' })).toHaveCount(0)
  await expect(page.locator('.opt input[type="number"]')).toHaveCount(2)
  await expect(page.locator('.row', { hasText: 'Scroll down' }).locator('.cap')).toHaveText('j')
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('adding a disabled site from the GUI takes effect', async () => {
  await setDsl(DEFAULT_DSL)
  const page = await openOptions()
  await page.locator('form.add input').fill('127.0.0.1')
  await page.locator('form.add button').click()
  await expect(page.locator('.site')).toHaveCount(1)

  const target = await ctx.newPage()
  await target.goto(`${base}/tall`)
  await target.waitForTimeout(700)
  expect(await target.evaluate(() => document.documentElement.dataset.vimplug)).toBeUndefined()

  await target.close()
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('a second injection does not produce a second engine', async () => {
  // Smooth scrolling hides the doubling: two scrollBy calls in one frame share a target.
  await setDsl(`${DEFAULT_DSL}\nset scrollSmooth = false`)
  const page = await open('/tall')

  const [sw] = ctx.serviceWorkers()
  // Target by URL: the Playwright page may not be the active tab, and the test would prove nothing.
  const injected = await sw!.evaluate(async (want: string) => {
    const tabs = await chrome.tabs.query({})
    const tab = tabs.find(t => t.url === want)
    if (tab?.id === undefined) return 'no tab'
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
    return 'injected'
  }, page.url())
  expect(injected).toBe('injected')
  await page.waitForTimeout(300)

  await page.keyboard.press('j')
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => window.scrollY)).toBe(60)
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('a colour scheme reaches the hints drawn on the page', async () => {
  await setDsl(`${DEFAULT_DSL}\nset theme = gruvbox-dark`)
  const page = await open('/links')
  await pressHint(page, 'f')

  const accent = await page.evaluate(
    () => (document.body.lastElementChild as HTMLElement).style.getPropertyValue('--vp-accent'),
  )
  expect(accent).toBe('#fabd2f')

  await page.keyboard.press('Escape')
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('a single override changes one token and leaves the others', async () => {
  await setDsl(`${DEFAULT_DSL}\nset theme = nord\nset themeAccent = "#ff0000"`)
  const page = await open('/links')
  await pressHint(page, 'f')

  const vars = await page.evaluate(() => {
    const host = document.body.lastElementChild as HTMLElement
    return {
      accent: host.style.getPropertyValue('--vp-accent'),
      bg: host.style.getPropertyValue('--vp-bg'),
    }
  })
  expect(vars.accent).toBe('#ff0000')
  expect(vars.bg).toBe('#2e3440')

  await page.keyboard.press('Escape')
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('find paints in the theme colours without touching the page root', async () => {
  await setDsl(`${DEFAULT_DSL}\nset theme = nord`)
  const page = await open('/find')

  await pressOverlay(page, '/')
  await page.keyboard.type('findme')
  await expect
    .poll(() => page.evaluate(() => document.getElementById('vimplug-find-style')?.textContent))
    .toContain('#a3be8c')
  expect(await page.evaluate(() => document.documentElement.getAttribute('style'))).toBeNull()

  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => CSS.highlights.has('vimplug-find'))).toBe(false)

  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('invariant 3: a disabled host never activates the engine', async () => {
  await setDsl('site 127.0.0.1 {\n  disable\n}')
  const page = await ctx.newPage()
  await page.goto(`${base}/tall`)
  await page.waitForTimeout(700)
  expect(await page.evaluate(() => document.documentElement.dataset.vimplug)).toBeUndefined()
  await page.keyboard.press('j')
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.close()
  await setDsl(DEFAULT_DSL)
})

test('a label typed with Shift opens the link in a background tab', async () => {
  const page = await open('/links')
  const opened = ctx.waitForEvent('page')
  await pressHint(page, 'f')
  await page.keyboard.press('Shift+f')
  const tab = await opened
  await tab.waitForLoadState()
  const [sw] = ctx.serviceWorkers()
  const active = await sw!.evaluate(
    async (url: string) => (await chrome.tabs.query({})).find(t => t.url === url)?.active,
    `${base}/tall`,
  )
  expect(active).toBe(false)
  await tab.close()
  await page.close()
})

test('gs opens the page source beside the tab', async () => {
  const page = await open('/tall?source')
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect.poll(activeTabUrl).toBe(`view-source:${base}/tall?source`)
  await ctx.pages().at(-1)!.close()
  await page.close()
})

test('alt+p pins the tab and pressing it again unpins it', async () => {
  const page = await open('/tall?pin')
  const [sw] = ctx.serviceWorkers()
  const pinned = () =>
    sw!.evaluate(async () => (await chrome.tabs.query({ active: true }))[0]?.pinned)
  await page.keyboard.press('Alt+p')
  await expect.poll(pinned).toBe(true)
  await page.keyboard.press('Alt+p')
  await expect.poll(pinned).toBe(false)
  await page.close()
})

test('zi zooms in and z0 resets', async () => {
  const page = await open('/tall?zoom')
  const [sw] = ctx.serviceWorkers()
  const zoom = () =>
    sw!.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true })
      return Math.round((await chrome.tabs.getZoom!(tab!.id!)) * 100)
    })
  await page.keyboard.press('z')
  await page.keyboard.press('i')
  await expect.poll(zoom).toBe(110)
  await page.keyboard.press('z')
  await page.keyboard.press('0')
  await expect.poll(zoom).toBe(100)
  await page.close()
})

test('shift+w moves the tab to a window of its own', async () => {
  const page = await open('/tall?window')
  const [sw] = ctx.serviceWorkers()
  const windows = () => sw!.evaluate(async () => new Set((await chrome.tabs.query({})).map(t => t.windowId)).size)
  const before = await windows()
  await page.keyboard.press('Shift+w')
  await expect.poll(windows).toBe(before + 1)
  await page.close()
})

test('gF hands focus back from an iframe to the page', async () => {
  const page = await open('/framed')
  const frame = page.frames()[1]!
  await frame.waitForFunction(() => document.documentElement.dataset.vimplug === 'on')
  await page.evaluate(() => document.querySelector('iframe')!.focus())
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME')
  await page.keyboard.press('g')
  await page.keyboard.press('Shift+f')
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('BODY')
  await page.close()
})

test('^ returns to the tab used before this one', async () => {
  const first = await open('/tall?a')
  const second = await open('/tall?b')
  await first.bringToFront()
  await expect.poll(activeTabUrl).toContain('?a')
  await second.bringToFront()
  await expect.poll(activeTabUrl).toContain('?b')
  await second.keyboard.press('Shift+6')
  await expect.poll(activeTabUrl).toContain('?a')
  await first.close()
  await second.close()
})

test('an uppercase mark is reached from another tab, and reopens a closed page', async () => {
  const marked = await open('/tall?marked')
  await marked.evaluate(() => window.scrollTo(0, 1200))
  await marked.keyboard.press('Shift+m')
  await marked.keyboard.press('Shift+a')
  await marked.waitForTimeout(200)
  await marked.evaluate(() => window.scrollTo(0, 0))

  const other = await open('/links')
  await other.keyboard.press('`')
  await other.keyboard.press('Shift+a')
  await expect.poll(activeTabUrl).toBe(`${base}/tall?marked`)
  await expect.poll(() => marked.evaluate(() => window.scrollY)).toBe(1200)

  await marked.close()
  await other.bringToFront()
  await other.keyboard.press('`')
  const [reopened] = await Promise.all([
    ctx.waitForEvent('page'),
    other.keyboard.press('Shift+a'),
  ])
  await expect.poll(activeTabUrl).toBe(`${base}/tall?marked`)
  await expect.poll(() => reopened.evaluate(() => window.scrollY)).toBe(1200)
  await reopened.close()
  await other.close()
})
