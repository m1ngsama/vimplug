import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const EXT = resolve('dist/chrome')

const ctx = await chromium.launchPersistentContext('', {
  headless: false,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  viewport: { width: 1000, height: 820 },
  deviceScaleFactor: 2,
})

if (ctx.serviceWorkers().length === 0) await ctx.waitForEvent('serviceworker')
const [sw] = ctx.serviceWorkers()
const id = new URL(sw!.url()).host

const page = await ctx.newPage()
await page.goto(`chrome-extension://${id}/options.html`)
await page.waitForSelector('.cap')
// Playwright writes PNG or JPEG only, so convert with cwebp.
const png = join(mkdtempSync(join(tmpdir(), 'vimplug-')), 'settings.png')
await page.screenshot({ path: png })

await ctx.close()
execFileSync('cwebp', ['-quiet', '-q', '80', '-resize', '1000', '0', png, '-o', 'docs/settings.webp'])
console.info('wrote docs/settings.webp')
