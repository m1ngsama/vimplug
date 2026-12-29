import { expect, test, type Page } from '@playwright/test'
import { loadEngine, serveFixtures } from './harness.ts'

let base: string
let stop: () => void

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())
})
test.afterAll(() => stop())

async function openPane(page: Page) {
  await loadEngine(page, `${base}/pane`)
  await page.evaluate(() => {
    const pane = document.getElementById('pane')!
    pane.style.height = '230px'
    pane.innerHTML = `
      <div style="height:1400px"></div>
      <div id="one">zebra</div>
      <div style="height:900px"></div>
      <div id="two">zebra</div>
      <div style="height:400px"></div>`
    pane.scrollTop = 100
  })
  await page.keyboard.type('/zebra')
}

test('find previews the match in a pane and Escape restores its original position', async ({ page }) => {
  await openPane(page)
  await expect(page.locator('#one')).toBeInViewport()
  await page.keyboard.press('Escape')
  expect(await page.locator('#pane').evaluate(el => el.scrollTop)).toBe(100)
})

test('a failed search restores a pane even after several matching prefixes', async ({ page }) => {
  await openPane(page)
  expect(await page.locator('#pane').evaluate(el => el.scrollTop)).toBeGreaterThan(100)
  await page.keyboard.press('x')
  expect(await page.locator('#pane').evaluate(el => el.scrollTop)).toBe(100)
})

test('n and N reveal matches in the pane and clearing the highlights keeps the committed position', async ({ page }) => {
  await openPane(page)
  await page.keyboard.press('Enter')
  await page.keyboard.press('n')
  await expect(page.locator('#two')).toBeInViewport()
  await page.keyboard.press('Shift+n')
  await expect(page.locator('#one')).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(page.locator('#one')).toBeInViewport()
})

test('a match in a shadow root can scroll both the host pane and a nested pane', async ({ page }) => {
  await loadEngine(page, `${base}/pane`)
  await page.evaluate(() => {
    const outer = document.getElementById('pane')!
    outer.innerHTML = '<div style="height:1500px"></div><div id="host"></div>'
    const root = document.getElementById('host')!.attachShadow({ mode: 'open' })
    root.innerHTML = '<div id="inner" style="height:140px;overflow:auto"><div style="height:900px"></div><span id="hit">zebra</span></div>'
    outer.scrollTop = 120
    root.getElementById('inner')!.scrollTop = 77
  })
  await page.keyboard.type('/zebra')
  await expect(page.locator('#hit')).toBeInViewport()
  await page.keyboard.press('Escape')
  expect(await page.locator('#pane').evaluate(el => el.scrollTop)).toBe(120)
  expect(await page.locator('#inner').evaluate(el => el.scrollTop)).toBe(77)
})

test('clearing a search preserves a manual selection of the same text elsewhere', async ({ page }) => {
  await loadEngine(page, `${base}/twice`)
  await page.keyboard.type('/marker')
  await page.keyboard.press('Enter')
  await page.evaluate(() => {
    const text = document.getElementById('two')!.firstChild as Text
    const start = text.data.indexOf('marker')
    getSelection()!.setBaseAndExtent(text, start, text, start + 'marker'.length)
  })
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('marker')
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('marker')
})

test('a large search selects and wraps through all 130000 matches', async ({ page }) => {
  await loadEngine(page, `${base}/shadow`)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.evaluate(() => {
    document.getElementById('h')!.innerHTML = '<pre>' + ('z '.repeat(25) + '\n').repeat(5200) + '</pre>'
  })
  const current = () => page.evaluate(() => {
    const range = CSS.highlights.get('vimplug-find-current')!.values().next().value!
    // WebKit splits long runs of text across several nodes.
    const prefix = document.createRange()
    prefix.selectNodeContents(document.querySelector('pre')!)
    prefix.setEnd(range.startContainer, range.startOffset)
    return [getSelection()?.toString(), prefix.toString().length]
  })
  await page.keyboard.type('/z')
  expect(errors).toEqual([])
  await page.keyboard.press('Enter')
  expect(await current()).toEqual(['z', 0])
  await page.keyboard.press('Shift+n')
  expect(await current()).toEqual(['z', 5200 * 51 - 3])
  await page.keyboard.press('n')
  expect(await current()).toEqual(['z', 0])
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => CSS.highlights.has('vimplug-find'))).toBe(false)
  expect(errors).toEqual([])
})
