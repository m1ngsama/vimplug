import { expect, test, type Page } from '@playwright/test'
import { loadEngine, serveFixtures, state } from './harness.ts'

let base: string
let stop: () => Promise<void>

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())
})
test.afterAll(() => stop())

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const roots = new WeakMap<Element, ShadowRoot>()
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init)
      roots.set(this, root)
      return root
    }
    Object.assign(window, { focusedInput: () => roots.get(document.activeElement!)?.activeElement })
  })
  await loadEngine(page, `${base}/find`)
})

function imeKey(page: Page, key: string, init: Pick<KeyboardEventInit, 'isComposing' | 'keyCode'>) {
  return page.evaluate(({ key, init }) => {
    const input: HTMLInputElement = (window as any).focusedInput()
    const event = new KeyboardEvent('keydown', {
      key, ...init, bubbles: true, composed: true, cancelable: true,
    })
    input.dispatchEvent(event)
    return { prevented: event.defaultPrevented, value: input.value }
  }, { key, init })
}

test('choosing an IME candidate leaves find open until the next Enter', async ({ page }) => {
  await page.keyboard.press('/')
  await page.keyboard.type('中文')
  expect(await imeKey(page, 'Enter', { isComposing: true })).toEqual({ prevented: false, value: '中文' })
  expect((await state(page)).focusInOverlay).toBe(true)
  await page.keyboard.press('Enter')
  expect((await state(page)).panels).toBe(0)
})

test('the IME can navigate candidates without recalling a find query', async ({ page }) => {
  await page.keyboard.press('/')
  await page.keyboard.type('中文')
  expect(await imeKey(page, 'ArrowUp', { keyCode: 229 })).toEqual({ prevented: false, value: '中文' })
})

test('a WebKit keyCode 229 Escape leaves find open', async ({ page }) => {
  await page.keyboard.press('/')
  expect((await imeKey(page, 'Escape', { keyCode: 229 })).prevented).toBe(false)
  expect((await state(page)).focusInOverlay).toBe(true)
})

test('Escape and ArrowDown belong to the IME in the command palette', async ({ page }) => {
  await page.keyboard.press('Shift+;')
  expect((await imeKey(page, 'ArrowDown', { isComposing: true })).prevented).toBe(false)
  expect((await imeKey(page, 'Escape', { isComposing: true })).prevented).toBe(false)
  expect((await state(page)).focusInOverlay).toBe(true)
})

test('a WebKit keyCode 229 Enter does not run the selected command', async ({ page }) => {
  await page.keyboard.press('Shift+;')
  expect((await imeKey(page, 'Enter', { keyCode: 229 })).prevented).toBe(false)
  expect((await state(page)).focusInOverlay).toBe(true)
})

test('find leaves unmarked Enter to the IME during and just after composition', async ({ page }) => {
  await page.keyboard.press('/')
  const prevented = await page.evaluate(() => {
    const input: HTMLInputElement = (window as any).focusedInput()
    const options = { bubbles: true, composed: true, cancelable: true }
    const enter = () => !input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...options }))
    input.dispatchEvent(new CompositionEvent('compositionstart', options))
    const during = enter()
    input.dispatchEvent(new CompositionEvent('compositionend', { data: '中', ...options }))
    return { during, after: enter() }
  })
  expect(prevented).toEqual({ during: false, after: false })
  expect((await state(page)).focusInOverlay).toBe(true)
})

async function showModal(page: Page) {
  await page.evaluate(() => {
    document.body.innerHTML = '<dialog><button>Accept</button></dialog>'
    document.querySelector('dialog')!.showModal()
  })
}

test('find takes focus inside a modal and Escape leaves the dialog open', async ({ page }) => {
  await showModal(page)
  await page.keyboard.press('/')
  expect((await state(page)).focusInOverlay).toBe(true)
  await page.keyboard.press('Escape')
  expect((await state(page)).panels).toBe(0)
  expect(await page.locator('dialog:modal').count()).toBe(1)
})

test('another panel can take focus in the same modal after Escape', async ({ page }) => {
  await showModal(page)
  await page.keyboard.press('/')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Shift+;')
  expect((await state(page)).focusInOverlay).toBe(true)
})

test('closing the page dialog releases the command palette keyboard guard', async ({ page }) => {
  await showModal(page)
  await page.keyboard.press('Shift+;')
  expect((await state(page)).panels).toBe(1)
  await page.evaluate(() => {
    const dialog = document.querySelector('dialog')!
    return new Promise<void>(resolve => {
      dialog.addEventListener('close', () => resolve())
      dialog.close()
    })
  })
  expect((await state(page)).panels).toBe(0)
  await page.keyboard.press('/')
  expect((await state(page)).focusInOverlay).toBe(true)
})

test('find in a shadow dialog accepts keys and returns focus to its button', async ({ page }) => {
  await page.evaluate(() => {
    const host = document.createElement('div')
    document.body.append(host)
    const root = host.attachShadow({ mode: 'open' })
    root.innerHTML = '<dialog><button>Back</button></dialog>'
    root.querySelector('dialog')!.showModal()
  })
  await page.keyboard.press('/')
  await page.keyboard.type('findmethistext')
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => CSS.highlights.has('vimplug-find'))).toBe(true)
  await expect(page.locator('dialog button')).toBeFocused()
})

test('find opens after focus has left the last control of a modal', async ({ page }) => {
  await showModal(page)
  await page.evaluate(() => document.querySelector('button')!.blur())
  await page.keyboard.press('/')
  expect((await state(page)).focusInOverlay).toBe(true)
})

test('removing a dialog cannot leave a keyboard guard on the page', async ({ page }) => {
  await showModal(page)
  await page.keyboard.press('/')
  await page.evaluate(() => {
    document.querySelector('dialog')!.remove()
    document.addEventListener('keydown', e => { document.title = e.key })
  })
  await page.keyboard.press('q')
  expect(await page.title()).toBe('q')
  await page.keyboard.press('/')
  expect((await state(page)).focusInOverlay).toBe(true)
})

test('a field focused as a dialog closes keeps the next key', async ({ page }) => {
  await showModal(page)
  await page.keyboard.press('/')
  await page.evaluate(() => {
    const dialog = document.querySelector('dialog')!
    const input = document.createElement('input')
    document.body.append(input)
    return new Promise<void>(resolve => {
      dialog.addEventListener('close', () => resolve())
      dialog.close()
      input.focus()
    })
  })
  await page.keyboard.press('x')
  expect(await page.inputValue('input')).toBe('x')
})
