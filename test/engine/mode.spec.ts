import { test, expect } from '@playwright/test'
import { loadEngine, serveFixtures, state, composingKey } from './harness.ts'

let base: string
let stop: () => Promise<void>

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())
})

test.afterAll(async () => {
  await stop()
})

test.describe('find mode', () => {
  test('/ opens the panel and takes the keystrokes with it', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('/')
    await expect.poll(async () => (await state(page)).panels).toBe(1)
    await expect.poll(async () => (await state(page)).focusInOverlay).toBe(true)

    await page.keyboard.type('jjjj', { delay: 20 })
    await page.waitForTimeout(300)
    expect((await state(page)).scrollY).toBe(0)
  })

  test('Enter commits the search and returns to normal mode', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('/')
    await page.keyboard.type('findmethistext')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)

    await page.keyboard.press('Enter')
    await expect.poll(async () => (await state(page)).panels).toBe(0)

    const committed = await page.evaluate(() => window.scrollY)
    await page.keyboard.press('j')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(committed)
  })

  test('a committed search keeps its highlights so n can step', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('/')
    await page.keyboard.type('findmethistext')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)

    const painted = await page.evaluate(() =>
      CSS.highlights.has('vimplug-find'),
    )
    expect(painted).toBe(true)
  })

  test('Escape cancels the search and restores the pre-search position', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.evaluate(() => window.scrollTo(0, 120))
    const before = await page.evaluate(() => window.scrollY)

    await page.keyboard.press('/')
    await page.keyboard.type('findmethistext')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)

    await page.keyboard.press('Escape')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before)
    await expect.poll(async () => (await state(page)).panels).toBe(0)
  })

  test('n steps to the next match after a commit, and N comes back', async ({ page }) => {
    await loadEngine(page, `${base}/twice`)
    await page.keyboard.press('/')
    await page.keyboard.type('marker')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await state(page)).panels).toBe(0)
    const first = await page.evaluate(() => window.scrollY)

    await page.keyboard.press('n')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(first)
    const second = await page.evaluate(() => window.scrollY)

    await page.keyboard.press('Shift+n')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(second)
  })

  test('n wraps around rather than stopping at the last match', async ({ page }) => {
    await loadEngine(page, `${base}/twice`)
    await page.keyboard.press('/')
    await page.keyboard.type('marker')
    await page.keyboard.press('Enter')
    const first = await page.evaluate(() => window.scrollY)

    await page.keyboard.press('n')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(first)
    await page.keyboard.press('n')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(first)
  })

  test('a query that stops matching returns to where the search began', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('/')
    await page.keyboard.type('find', { delay: 20 })
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)

    await page.keyboard.type('zzznope', { delay: 20 })
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  })

  test('a query that stops matching drops the highlights with it', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('/')
    await page.keyboard.type('find', { delay: 20 })
    await page.waitForTimeout(200)
    await page.keyboard.type('zzznope', { delay: 20 })
    await page.waitForTimeout(200)
    const painted = await page.evaluate(
      () => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.size,
    )
    expect(painted).toBe(0)
  })

  test('a query matching nothing leaves the page where it was', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('/')
    await page.keyboard.type('qqqq', { delay: 10 })
    await page.waitForTimeout(300)
    expect((await state(page)).scrollY).toBe(0)
  })
})

test.describe('a page fighting for focus', () => {
  test('/ keeps the caret in the panel against a focus trap', async ({ page }) => {
    await loadEngine(page, `${base}/focusfight`)
    await page.keyboard.press('/')
    await page.waitForTimeout(300)
    await expect.poll(async () => (await state(page)).panels).toBe(1)
    await expect.poll(async () => (await state(page)).focusInOverlay).toBe(true)
  })

  test('what is typed reaches the panel, not the page field', async ({ page }) => {
    await loadEngine(page, `${base}/focusfight`)
    await page.keyboard.press('/')
    await page.waitForTimeout(300)
    await page.keyboard.type('findme', { delay: 20 })
    await page.waitForTimeout(200)
    expect(await page.inputValue('#trap')).toBe('')
    await expect.poll(async () => (await state(page)).focusInOverlay).toBe(true)
  })

  test('/ holds the caret against a page that refocuses on a timer', async ({ page }) => {
    await loadEngine(page, `${base}/refocus`)
    await page.keyboard.press('/')
    await page.waitForTimeout(400)
    await expect.poll(async () => (await state(page)).focusInOverlay).toBe(true)

    await page.keyboard.type('findme', { delay: 30 })
    await page.waitForTimeout(200)
    expect(await page.inputValue('#trap')).toBe('')
  })

  test("a site's single-key shortcuts do not fire on what is typed in the panel", async ({
    page,
  }) => {
    await loadEngine(page, `${base}/shortcuts`)
    await page.keyboard.press('/')
    await expect.poll(async () => (await state(page)).focusInOverlay).toBe(true)

    await page.keyboard.type('cases', { delay: 30 })
    await page.waitForTimeout(300)
    await expect.poll(async () => (await state(page)).focusInOverlay).toBe(true)
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('site-search')
  })

  test('the overlay gives focus back when it closes', async ({ page }) => {
    await loadEngine(page, `${base}/focusfight`)
    await page.keyboard.press('/')
    await page.waitForTimeout(300)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await state(page)).panels).toBe(0)
  })
})

test.describe('IME composition', () => {
  test('keys sent while an IME is composing never run as commands', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    for (const [key, code] of [
      ['j', 'KeyJ'],
      ['i', 'KeyI'],
      ['a', 'KeyA'],
      ['n', 'KeyN'],
      ['d', 'KeyD'],
      ['a', 'KeyA'],
      ['n', 'KeyN'],
    ] as const) {
      await composingKey(page, key, code)
    }
    await page.waitForTimeout(400)
    expect((await state(page)).scrollY).toBe(0)
  })

  test('a composing f does not open hints', async ({ page }) => {
    await loadEngine(page, `${base}/links`)
    const before = await page.evaluate(() => document.body.childElementCount)
    await composingKey(page, 'f', 'KeyF')
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.body.childElementCount)).toBe(before)
  })

  test('normal keys still work once composition is over', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    await composingKey(page, 'j', 'KeyJ')
    await page.waitForTimeout(150)
    expect((await state(page)).scrollY).toBe(0)

    await page.keyboard.press('j')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  })
})

test.describe('mode indicator', () => {
  test('pausing on a prefix shows help without taking focus until Escape', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    await page.keyboard.press('g')
    expect((await state(page)).panels).toBe(0)
    await expect.poll(async () => (await state(page)).panels).toBe(1)
    expect((await state(page)).focusInOverlay).toBe(false)
    await page.keyboard.press('Escape')
    expect((await state(page)).panels).toBe(0)
  })

  test('completing a sequence still runs it and retires the prefix help', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    await page.evaluate(() => window.scrollTo(0, 800))
    await page.keyboard.press('g')
    await expect.poll(async () => (await state(page)).panels).toBe(1)
    await page.keyboard.press('g')
    await expect.poll(async () => (await state(page)).scrollY).toBe(0)
    expect((await state(page)).panels).toBe(0)
  })

  test('focus in an input cancels a prefix before help appears', async ({ page }) => {
    await loadEngine(page, `${base}/textarea`)
    await page.keyboard.press('g')
    await page.locator('textarea').focus()
    await page.keyboard.press('g')
    await page.waitForTimeout(600)
    expect((await state(page)).panels).toBe(0)
    await expect(page.locator('textarea')).toHaveValue('g')
  })

  test('site-specific prefix help accepts a modified second key', async ({ page }) => {
    const dsl = 'site 127.0.0.1 {\n  map g<C-d> scrollDown\n}'
    await loadEngine(page, `${base}/tall`, dsl)
    await page.keyboard.press('g')
    await expect.poll(async () => (await state(page)).panels).toBe(1)
    await page.keyboard.press('Control+d')
    await expect.poll(async () => (await state(page)).scrollY).toBeGreaterThan(0)
    expect((await state(page)).panels).toBe(0)
  })

  test('an input method retires prefix help and the pending key', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    await page.keyboard.press('y')
    await expect.poll(async () => (await state(page)).panels).toBe(1)
    await composingKey(page, 'j', 'KeyJ')
    expect((await state(page)).panels).toBe(0)
    await page.keyboard.press('j')
    await expect.poll(async () => (await state(page)).scrollY).toBeGreaterThan(0)
  })

  test('normal mode shows nothing', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    await expect.poll(async () => (await state(page)).panels).toBe(0)
  })

  test('i shows an indicator and Escape takes it away', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    await page.keyboard.press('i')
    await expect.poll(async () => (await state(page)).panels).toBe(1)

    await page.keyboard.press('Escape')
    await expect.poll(async () => (await state(page)).panels).toBe(0)
  })

  test('visual mode shows an indicator', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('v')
    await expect.poll(async () => (await state(page)).panels).toBe(1)

    await page.keyboard.press('Escape')
    await expect.poll(async () => (await state(page)).panels).toBe(0)
  })

  // The outer page never receives the keys that would retire it: keydown does not cross frames.
  test('a focused iframe leaves no indicator on the outer page', async ({ page }) => {
    await loadEngine(page, `${base}/framed`)
    await page.evaluate(() => document.querySelector('iframe')?.focus())
    await page.waitForTimeout(200)
    expect((await state(page)).panels).toBe(0)
  })

  test('Control leaves visual mode the way Escape does', async ({ page }) => {
    await loadEngine(page, `${base}/find`)
    await page.keyboard.press('v')
    await expect.poll(async () => (await state(page)).panels).toBe(1)

    await page.keyboard.press('Control')
    await expect.poll(async () => (await state(page)).panels).toBe(0)
  })

  test('the indicator is themed rather than borrowing the page styles', async ({ page }) => {
    await loadEngine(page, `${base}/tall`)
    await page.keyboard.press('i')
    const accent = await page.evaluate(
      () => (document.body.lastElementChild as HTMLElement).style.getPropertyValue('--vp-accent'),
    )
    expect(accent).not.toBe('')
  })
})

for (const missing of ['registry', 'constructor', 'both'] as const) {
  test.describe(`find without the Highlight ${missing}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(missing => {
        if (missing !== 'constructor') delete (CSS as any).highlights
        if (missing !== 'registry') delete (window as any).Highlight
        const roots: ShadowRoot[] = []
        ;(window as any).__testShadows = roots
        const attach = Element.prototype.attachShadow
        Element.prototype.attachShadow = function (init) {
          const root = attach.call(this, init)
          roots.push(root)
          return root
        }
      }, missing)
    })

    test('counts, commits, steps, wraps and recalls matches without painting', async ({ page }) => {
      await loadEngine(page, `${base}/twice`)
      expect(await page.evaluate(() => ({
        registry: typeof CSS.highlights !== 'undefined',
        constructor: typeof Highlight !== 'undefined',
      }))).toEqual({ registry: missing === 'constructor', constructor: missing === 'registry' })

      await page.keyboard.press('/')
      await expect.poll(async () => (await state(page)).focusInOverlay).toBe(true)
      await page.keyboard.type('marker')
      await expect.poll(() => page.evaluate(() =>
        (window as any).__testShadows.find((r: ShadowRoot) => r.querySelector('.status'))
          ?.querySelector('.status')?.textContent,
      )).toBe('2 matches')
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
      await page.keyboard.press('Enter')
      await expect.poll(async () => (await state(page)).panels).toBe(0)
      const selected = () => page.evaluate(() => ({
        text: getSelection()?.toString(),
        id: getSelection()?.anchorNode?.parentElement?.id,
      }))
      await expect.poll(selected).toEqual({ text: 'marker', id: 'one' })
      const first = await page.evaluate(() => window.scrollY)

      await page.keyboard.press('n')
      await expect.poll(selected).toEqual({ text: 'marker', id: 'two' })
      await page.keyboard.press('n')
      await expect.poll(selected).toEqual({ text: 'marker', id: 'one' })
      await page.keyboard.press('Shift+n')
      await expect.poll(selected).toEqual({ text: 'marker', id: 'two' })
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(first)
      expect(await page.evaluate(() => ({
        style: document.getElementById('vimplug-find-style') !== null,
        painted: CSS.highlights?.has('vimplug-find') ?? false,
      }))).toEqual({ style: false, painted: false })

      await page.keyboard.press('Escape')
      expect(await page.evaluate(() => getSelection()?.toString())).toBe('')
      const origin = await page.evaluate(() => window.scrollY)
      await page.keyboard.press('j')
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(origin)

      await loadEngine(page, `${base}/twice`)
      await page.keyboard.press('n')
      await expect.poll(selected).toEqual({ text: 'marker', id: 'one' })
    })

    test('cancel restores the origin and a failed query does not move it', async ({ page }) => {
      await loadEngine(page, `${base}/find`)
      await page.evaluate(() => window.scrollTo(0, 120))
      const origin = await page.evaluate(() => window.scrollY)
      await page.keyboard.press('/')
      await page.keyboard.type('findmethistext')
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
      await page.keyboard.press('Escape')
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(origin)
      await expect.poll(async () => (await state(page)).panels).toBe(0)

      await page.keyboard.press('/')
      await page.keyboard.type('jjjj')
      await expect.poll(() => page.evaluate(() =>
        (window as any).__testShadows.findLast((r: ShadowRoot) => r.querySelector('.status'))
          ?.querySelector('.status')?.textContent,
      )).toBe('No matches')
      expect(await page.evaluate(() => window.scrollY)).toBe(origin)
      await page.keyboard.press('Enter')
      await expect.poll(async () => (await state(page)).panels).toBe(0)
    })

    test('searches an open shadow root without adopting a highlight stylesheet', async ({ page }) => {
      await loadEngine(page, `${base}/shadow`)
      await page.evaluate(() => {
        const host = document.getElementById('h')!
        host.style.marginTop = '1800px'
        host.attachShadow({ mode: 'open' }).innerHTML = '<p>zebraword</p>'
      })
      await page.keyboard.press('/')
      await page.keyboard.type('zebra')
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000)
      expect(await page.evaluate(() =>
        document.getElementById('h')!.shadowRoot!.adoptedStyleSheets.length,
      )).toBe(0)
      expect(await page.evaluate(() => document.getElementById('vimplug-find-style'))).toBeNull()
    })
  })
}
