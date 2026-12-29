import { test, expect } from '@playwright/test'
import { loadEngine, serveFixtures } from './harness.ts'

let base: string
let stop: () => Promise<void>

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())
})

test.afterAll(async () => {
  await stop()
})

test('gi skips hidden and disabled fields in an earlier pane', async ({ page }) => {
  await loadEngine(page, `${base}/panes`)
  await page.evaluate(() => {
    document.getElementById('left')!.innerHTML = `
      <div style="opacity:0"><input></div>
      <input style="visibility:hidden">
      <fieldset disabled><input></fieldset>
      <div inert><textarea></textarea></div>`
    document.getElementById('right')!.innerHTML = '<input type="search" id="search">'
  })
  await page.keyboard.press('g')
  await page.keyboard.press('i')
  await page.keyboard.type('jj')
  expect(await page.inputValue('#search')).toBe('jj')
})

test('2gi counts fields in nested open shadow roots at their host position', async ({ page }) => {
  await loadEngine(page, `${base}/shadow`)
  await page.evaluate(() => {
    const host = document.getElementById('h')!
    host.before(document.createElement('input'))
    host.after(document.createElement('textarea'))
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.innerHTML = '<input readonly><div></div>'
    const nested = shadow.querySelector('div')!.attachShadow({ mode: 'open' })
    nested.innerHTML = '<input id="inside">'
  })
  await page.keyboard.press('2')
  await page.keyboard.press('g')
  await page.keyboard.press('i')
  await page.keyboard.type('jk')
  expect(await page.inputValue('#inside')).toBe('jk')
})

test('gi leaves i to the page when every field is unavailable', async ({ page }) => {
  await loadEngine(page, `${base}/shadow`)
  await page.evaluate(() => {
    const host = document.getElementById('h')!
    host.inert = true
    host.attachShadow({ mode: 'open' }).innerHTML = '<input>'
    host.insertAdjacentHTML('afterend', '<fieldset disabled><input></fieldset>')
    document.addEventListener('keydown', e => {
      if (e.key === 'i') document.title = 'page received i'
    })
  })
  await page.keyboard.press('g')
  await page.keyboard.press('i')
  expect(await page.title()).toBe('page received i')
})

test('gi stays within the modal even when another field comes first', async ({ page }) => {
  await loadEngine(page, `${base}/shadow`)
  await page.evaluate(() => {
    document.getElementById('h')!.innerHTML = '<input><dialog><button>Next</button><input></dialog>'
    document.querySelector('dialog')!.showModal()
  })
  await page.keyboard.type('gi')
  await page.keyboard.type('x')
  expect(await page.inputValue('dialog input')).toBe('x')
})
