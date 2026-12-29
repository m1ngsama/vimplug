import { test, expect, type Page } from '@playwright/test'
import { DEFAULT_DSL } from '../../src/shared/config.ts'
import { loadEngine, serveFixtures } from './harness.ts'

let base: string
let stop: () => void

test.beforeAll(async () => {
  ;({ base, stop } = await serveFixtures())
})
test.afterAll(() => stop())

async function recordCopies(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          document.title = text
          document.body.dataset.writes = String(Number(document.body.dataset.writes ?? 0) + 1)
        },
      },
    })
  })
}

const opened = (page: Page) => page.evaluate(() =>
  ((window as any).__vimplugSent as { type: string }[]).filter(m => m.type === 'openUrl'),
)

test('yf skips non-links and copies the first real link', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await recordCopies(page)
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('afterbegin',
      '<button>Save</button><input><a href="">empty</a><a href="javascript:void(0)">script</a>')
  })
  await page.keyboard.type('yff')
  expect(await page.title()).toBe(`${base}/tall`)
})

test('yf resolves a relative URL against the base of the document', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await recordCopies(page)
  await page.evaluate(() => {
    document.head.insertAdjacentHTML('beforeend', '<base href="/guide/">')
    document.querySelector('a')!.setAttribute('href', 'next')
  })
  await page.keyboard.type('yff')
  expect(await page.title()).toBe(`${base}/guide/next`)
})

test('background hints skip buttons and non-web links', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.evaluate(() => {
    document.body.prepend(document.querySelector('button')!)
    document.querySelector('button')!.insertAdjacentHTML('afterend', '<a href="mailto:a@example.org">Mail</a>')
  })
  await page.keyboard.press('Alt+f')
  await page.keyboard.press('f')
  expect(await page.title()).not.toBe('clicked')
  expect(await opened(page)).toEqual([{ type: 'openUrl', url: `${base}/tall`, active: false }])
})

test('a link that loses its address cannot turn into a click during multi-open', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.press('Alt+f')
  await page.evaluate(() => {
    const a = document.querySelector('a')!
    a.removeAttribute('href')
    a.onclick = () => { document.title = 'clicked' }
  })
  await page.keyboard.press('f')
  expect(await page.title()).not.toBe('clicked')
  expect(await opened(page)).toEqual([])
})

test('the iframe owns the URL of its background link', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.evaluate(() => {
    const frame = document.createElement('iframe')
    document.body.prepend(frame)
    frame.contentDocument!.head.innerHTML = '<base href="/notes/article">'
    frame.contentDocument!.body.innerHTML = '<a href="next">Article</a>'
  })
  await page.keyboard.press('Alt+f')
  await page.keyboard.press('f')
  expect(await opened(page)).toEqual([{ type: 'openUrl', url: `${base}/notes/next`, active: false }])
})

test('confirmed text hints keep slow typing out of normal mode', async ({ page }) => {
  await loadEngine(page, `${base}/links`, `${DEFAULT_DSL}\nset hintConfirm = true`)
  await page.evaluate(() => {
    document.body.innerHTML = '<a href="/a">Read</a><a href="/b">Edit</a><button>Oxford</button>'
    document.querySelector('button')!.onclick = () => { document.title = 'clicked' }
  })
  await page.keyboard.type('fo')
  await page.waitForTimeout(350)
  await page.keyboard.press('x')
  expect(await page.title()).not.toBe('clicked')
  expect(await page.evaluate(() => (window as any).__vimplugSent)).not.toContainEqual(
    expect.objectContaining({ id: 'closeTab' }),
  )
  await page.keyboard.press('Enter')
  expect(await page.title()).toBe('clicked')
  await page.evaluate(() => { document.title = '' })
  await page.keyboard.type('fd')
  expect(await page.title()).toBe('clicked')
})

test('hinting inside a modal draws in the top layer and leaves the dialog open', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.evaluate(() => {
    document.body.innerHTML = '<dialog><button>Accept</button></dialog>'
    document.querySelector('dialog')!.showModal()
  })
  await page.keyboard.press('f')
  expect(await page.locator(':popover-open').count()).toBe(1)
  await page.keyboard.press('Escape')
  expect(await page.locator(':popover-open').count()).toBe(0)
  expect(await page.locator('dialog:modal').count()).toBe(1)
})

test('a page popover stays open when hints appear and disappear', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.evaluate(() => {
    document.body.innerHTML = '<div popover><button>Accept</button></div>'
    document.querySelector('div')!.showPopover()
  })
  await page.keyboard.press('f')
  expect(await page.locator(':popover-open').count()).toBe(2)
  await page.keyboard.press('Escape')
  expect(await page.locator(':popover-open').count()).toBe(1)
})

test('batch copy writes the selected links once in selection order', async ({ page }) => {
  await loadEngine(page, `${base}/links`, `${DEFAULT_DSL}\nmap yc hintCopyUrls`)
  await recordCopies(page)
  await page.keyboard.type('ycjf')
  expect(await page.title()).toBe('')
  await page.keyboard.press('Enter')
  expect(await page.locator('title').textContent()).toBe(`${base}/textarea\n${base}/tall`)
  expect(await page.locator('body').getAttribute('data-writes')).toBe('1')
})

test('choosing a pane overrides the centre until the pane disappears', async ({ page }) => {
  await loadEngine(page, `${base}/panes`, `${DEFAULT_DSL}\nmap gp hintScroll\nset scrollSmooth = false`)
  await page.keyboard.type('gpfj')
  await expect.poll(() => page.locator('#left').evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await page.locator('#right').evaluate(el => el.scrollTop)).toBe(0)
  await page.locator('#left').evaluate(el => el.remove())
  await page.keyboard.press('j')
  await expect.poll(() => page.locator('#right').evaluate(el => el.scrollTop)).toBeGreaterThan(0)
})

test('the selected pane can return to the top from its bottom edge', async ({ page }) => {
  await loadEngine(page, `${base}/panes`, `${DEFAULT_DSL}\nset scrollSmooth = false`)
  await page.keyboard.press('Shift+;')
  await page.keyboard.type('choose a scroll')
  await page.keyboard.press('Enter')
  await page.keyboard.press('f')
  await page.keyboard.press('Shift+g')
  const position = () => page.locator('#left').evaluate(el => el.scrollTop)
  await expect.poll(position).toBeGreaterThan(0)
  await page.keyboard.type('gg')
  await expect.poll(position).toBe(0)
})

test('the palette can start a batch that Escape discards without copying', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await recordCopies(page)
  await page.keyboard.press('Shift+;')
  await page.keyboard.type('copy multiple')
  await page.keyboard.press('Enter')
  await page.keyboard.type('fj')
  await page.keyboard.press('Escape')
  expect(await page.title()).toBe('')
  expect(page.url()).toBe(`${base}/links`)
})

test('batch copy drops a second selection of the same link', async ({ page }) => {
  await loadEngine(page, `${base}/links`, `${DEFAULT_DSL}\nmap yc hintCopyUrls`)
  await recordCopies(page)
  await page.keyboard.type('ycfjf')
  await page.keyboard.press('Enter')
  expect(await page.title()).toBe(`${base}/textarea`)
})

test('a covered input does not take the first label from a dialog button', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.evaluate(() => {
    document.body.innerHTML = '<input><div style="position:fixed;inset:0;background:white"><button>Close</button></div>'
    document.querySelector('button')!.onclick = () => { document.title = 'closed' }
  })
  await page.keyboard.type('ff')
  expect(await page.title()).toBe('closed')
})

test('a covered frame cannot supply a link for yf', async ({ page }) => {
  await loadEngine(page, `${base}/framed-links`)
  await recordCopies(page)
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend',
      '<div style="position:fixed;inset:0;background:white"><a href="/top">Top</a></div>')
  })
  await page.keyboard.type('yff')
  expect(await page.title()).toBe(`${base}/top`)
})

test('a pane scroll retires hints only if the targets actually move', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.evaluate(() => {
    document.body.innerHTML = '<div style="height:80px;overflow:auto"><button>Save</button><p style="height:500px"></p></div>'
  })
  await page.keyboard.press('f')
  const pane = page.locator('body > div').first()
  await pane.evaluate(el => el.dispatchEvent(new Event('scroll')))
  expect(await page.locator(':popover-open').count()).toBe(1)
  await pane.evaluate(el => { el.scrollTop = 150 })
  await expect(page.locator(':popover-open')).toHaveCount(0)
})

test('scrolling inside an open shadow root retires displaced hints', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.evaluate(() => {
    const host = document.createElement('section')
    document.body.prepend(host)
    host.attachShadow({ mode: 'open' }).innerHTML =
      '<div style="height:80px;overflow:auto"><button>Save</button><p style="height:500px"></p></div>'
  })
  await page.keyboard.press('f')
  expect(await page.locator(':popover-open').count()).toBe(1)
  await page.locator('section div').evaluate(el => { el.scrollTop = 150 })
  await expect(page.locator(':popover-open')).toHaveCount(0)
})

test('scrolling a same-origin frame retires its displaced hints', async ({ page }) => {
  await loadEngine(page, `${base}/framed-links`)
  await page.keyboard.press('f')
  expect(await page.locator(':popover-open').count()).toBe(1)
  await page.locator('iframe').evaluate(frame => (frame as HTMLIFrameElement).contentWindow!.scrollTo(0, 300))
  await expect(page.locator(':popover-open')).toHaveCount(0)
})

test('multi-open rejects a new destination on the same anchor', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.press('Alt+f')
  await page.locator('#a1').evaluate(a => a.setAttribute('href', '/replacement'))
  await page.keyboard.press('f')
  expect(await opened(page)).toEqual([])
  expect(await page.locator(':popover-open').count()).toBe(0)
})

test('a button that moved away from its label cannot be clicked', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.press('f')
  await page.locator('#b1').evaluate(button => { button.style.marginLeft = '120px' })
  await page.keyboard.press('d')
  expect(await page.title()).not.toBe('clicked')
})

test('a button disabled after hints appeared cannot be clicked', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.press('f')
  await page.locator('#b1').evaluate(button => button.setAttribute('aria-disabled', 'true'))
  await page.keyboard.press('d')
  expect(await page.title()).not.toBe('clicked')
})

test('a text match cannot click through a new overlay', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.type('ft')
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:0;background:white"></div>')
  })
  await page.keyboard.press('h')
  await expect(page.locator(':popover-open')).toHaveCount(0)
  expect(await page.title()).not.toBe('clicked')
})

test('leaving the window cancels a pending text match', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.type('fth')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(page.locator(':popover-open')).toHaveCount(0)
  expect(await page.title()).not.toBe('clicked')
})

test('erasing an uppercase filter also clears its background-tab modifier', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.locator('#a1').evaluate(a => {
    a.addEventListener('click', () => {
      const sent = (window as any).__vimplugSent as { type: string }[]
      sessionStorage.setItem('opensAtClick', JSON.stringify(sent.filter(m => m.type === 'openUrl')))
    })
  })
  await page.keyboard.press('f')
  await page.keyboard.press('Shift+T')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('f')
  await expect(page).toHaveURL(`${base}/tall`)
  expect(await page.evaluate(() => sessionStorage.getItem('opensAtClick'))).toBe('[]')
  expect(await opened(page)).toEqual([])
})

test('reusing a button for a different action invalidates its hint', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.keyboard.press('f')
  await page.locator('#b1').evaluate(button => { button.textContent = 'Delete' })
  await page.keyboard.press('d')
  expect(await page.title()).not.toBe('clicked')
})

test('a disabled fieldset and a pointer cursor cannot make a disabled button selectable', async ({ page }) => {
  await loadEngine(page, `${base}/links`)
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('afterbegin',
      '<fieldset disabled><button>One</button></fieldset><button disabled style="cursor:pointer">Two</button>')
  })
  await page.keyboard.type('ff')
  await expect(page).toHaveURL(`${base}/tall`)
})

test('gf gives the first label to a visible frame', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.evaluate(() => {
    document.body.innerHTML = '<iframe></iframe><div style="position:fixed;inset:0;background:white"><iframe id="front"></iframe></div>'
  })
  await page.keyboard.type('gff')
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('front')
})

test('links in separate frames keep separate hints even at the same local coordinates', async ({ page }) => {
  await loadEngine(page, `${base}/tall`)
  await page.evaluate(() => {
    document.body.innerHTML = '<iframe></iframe><iframe></iframe>'
    const [left, right] = document.querySelectorAll('iframe')
    left!.contentDocument!.body.innerHTML = '<a href="/tall">One</a>'
    right!.contentDocument!.body.innerHTML = '<a href="/tall">Two</a>'
    right!.contentDocument!.querySelector('a')!.onclick = event => {
      event.preventDefault()
      document.title = 'second frame'
    }
  })
  await page.keyboard.type('fj')
  expect(await page.title()).toBe('second frame')
})
