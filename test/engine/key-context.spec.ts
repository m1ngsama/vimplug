import { test, expect, type Page } from '@playwright/test'
import { DEFAULT_DSL } from '../../src/shared/config.ts'
import { loadEngine, serveFixtures } from './harness.ts'

let base: string
let stop: () => void

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())
})
test.afterAll(() => stop())

const actions = (page: Page) => page.evaluate(() =>
  ((window as any).__vimplugSent as { type: string }[]).filter(m => m.type === 'runAction'),
)

const closeOne = [{ type: 'runAction', id: 'closeTab', count: 1 }]

async function component(page: Page): Promise<void> {
  await loadEngine(page, `${base}/shadow`)
  await page.evaluate(() => {
    const root = document.getElementById('h')!.attachShadow({ mode: 'open' })
    root.innerHTML = '<button>Next</button><input>'
  })
}

test('typing after moving focus within a shadow root cannot close a tab', async ({ page }) => {
  await component(page)
  await page.focus('button')
  await page.keyboard.press('Tab')
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual([])
  expect(await page.inputValue('input')).toBe('x')
})

test('leaving a field for a button in the same shadow root restores commands', async ({ page }) => {
  await component(page)
  await page.focus('input')
  await page.focus('button')
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})

test('removing a focused field restores the first command even without blur', async ({ page }) => {
  await component(page)
  await page.focus('input')
  await page.locator('input').evaluate(el => el.remove())
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})

test('a focused control can enter and leave editing without moving focus', async ({ page }) => {
  await component(page)
  const button = page.locator('button')
  await button.focus()
  await button.evaluate(el => el.setAttribute('role', 'textbox'))
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual([])
  await button.evaluate(el => el.removeAttribute('role'))
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})

test('native date fields keep their keys', async ({ page }) => {
  await component(page)
  await page.locator('input').evaluate(el => el.setAttribute('type', 'date'))
  await page.focus('input')
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual([])
})

test('an expanded combobox keeps focus on its inner field until dismissed', async ({ page }) => {
  await loadEngine(page, `${base}/shadow`)
  await page.evaluate(() => {
    document.getElementById('h')!.innerHTML = '<div role="combobox" aria-expanded="true"><input></div>'
  })
  await page.focus('input')
  await page.keyboard.press('Escape')
  await expect(page.locator('input')).toBeFocused()
  await page.locator('[role=combobox]').evaluate(el => el.setAttribute('aria-expanded', 'false'))
  await page.keyboard.press('Escape')
  await expect(page.locator('input')).not.toBeFocused()
})

test('a count cannot carry across a window blur', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.keyboard.press('7')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})

test('leaving the window cancels a pending mark', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.keyboard.press('Shift+m')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})

test('passNextKey cannot consume a command after a window blur', async ({ page }) => {
  await loadEngine(page, `${base}/tall`, `${DEFAULT_DSL}\nmap q passNextKey`)
  await page.keyboard.press('q')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})

test('a browser shortcut cannot choose a hint', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.press('f')
  await page.keyboard.press('Meta+d')
  expect(await page.title()).not.toBe('clicked')
  await page.keyboard.press('d')
  expect(await page.title()).toBe('clicked')
})

test('a browser shortcut cannot set a pending mark', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.keyboard.press('Shift+m')
  await page.keyboard.press('Meta+x')
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual([])
})

test('a browser shortcut does not open a visual selection', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.keyboard.press('v')
  await page.keyboard.press('Meta+p')
  await page.keyboard.press('l')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('h')
})

test('compositionstart cancels a pending text hint before the next key', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.type('fth')
  await page.evaluate(() => document.dispatchEvent(new CompositionEvent('compositionstart')))
  await expect(page.locator(':popover-open')).toHaveCount(0)
  expect(await page.title()).not.toBe('clicked')
})

test('starting composition discards an incomplete count', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.keyboard.press('7')
  await page.evaluate(() => {
    document.dispatchEvent(new CompositionEvent('compositionstart'))
    document.dispatchEvent(new CompositionEvent('compositionend'))
    return new Promise<void>(resolve => setTimeout(resolve, 0))
  })
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})

test('editing inside a component after focusing its host is safe', async ({ page }) => {
  await component(page)
  await page.locator('#h').evaluate(host => { host.tabIndex = 0 })
  await page.focus('#h')
  await page.focus('input')
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual([])
  expect(await page.inputValue('input')).toBe('x')
})

test('returning to a focusable host restores commands', async ({ page }) => {
  await component(page)
  await page.locator('#h').evaluate(host => { host.tabIndex = 0 })
  await page.focus('input')
  await page.focus('#h')
  await page.keyboard.press('x')
  expect(await actions(page)).toEqual(closeOne)
})
