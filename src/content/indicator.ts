import { applyTheme, type Tokens } from '../shared/theme.ts'
import type { Matcher } from '../shared/matcher.ts'
import type { Mode } from './mode.ts'
import { helpRows } from './overlay/help.ts'
import { styleShadow } from './shadow-style.ts'

export function indicatorLabel(m: Mode): string | null {
  if (m === 'passthrough') return '-- INSERT --'
  if (m === 'visual') return '-- VISUAL --'
  return null
}

const STYLE = `
:host { all: initial }
.badge {
  position: fixed; left: 12px; bottom: 12px; z-index: 2147483646;
  padding: 4px 10px; border-radius: 6px;
  background: var(--vp-accent); color: var(--vp-accent-fg);
  font: 600 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: .04em; pointer-events: none;
}
.keys {
  display: grid; grid-template-columns: auto 1fr; gap: 5px 12px;
  box-sizing: border-box; max-width: calc(100vw - 24px); max-height: calc(100vh - 24px);
  padding: 12px 16px; overflow: hidden; overflow-wrap: anywhere;
  background: var(--vp-bg); color: var(--vp-fg); border: 1px solid var(--vp-border);
  box-shadow: 0 4px 20px rgba(0,0,0,.18); font: 13px/1.4 system-ui; letter-spacing: normal;
}
kbd {
  align-self: start; justify-self: end; padding: 1px 5px; border-radius: 4px;
  background: var(--vp-accent); color: var(--vp-accent-fg);
  font: 600 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
}
`

const FLASH_MS = 1500
const PREFIX_MS = 450

export interface Indicator {
  mode(m: Mode): void
  flash(text: string): void
  prefix(matcher: Matcher): void
}

export function createIndicator(theme: Tokens): Indicator {
  let host: HTMLElement | null = null
  let badge: HTMLElement | null = null
  let label: string | null = null
  let flashing: ReturnType<typeof setTimeout> | undefined
  let waiting: ReturnType<typeof setTimeout> | undefined

  const render = (text: string | null) => {
    if (text === null) {
      host?.remove()
      host = null
      badge = null
      return
    }
    if (!badge) {
      host = document.createElement('div')
      host.dataset.vimplugUi = ''
      const shadow = host.attachShadow({ mode: 'closed' })
      styleShadow(shadow, STYLE)
      badge = document.createElement('div')
      shadow.append(badge)
      applyTheme(host, theme)
      document.body.append(host)
    }
    badge.className = 'badge'
    badge.textContent = text
    return badge
  }

  return {
    prefix(matcher) {
      if (waiting !== undefined) {
        clearTimeout(waiting)
        waiting = undefined
        if (flashing === undefined) render(label)
      }
      if (!matcher.pending) return
      waiting = setTimeout(() => {
        const rows = helpRows(matcher.continuations())
        if (!rows.length) return
        clearTimeout(flashing)
        flashing = undefined
        const panel = render('')!
        panel.classList.add('keys')
        for (const row of rows) {
          const key = document.createElement('kbd')
          key.textContent = row.sub!
          panel.append(key, row.label)
        }
      }, PREFIX_MS)
    },
    mode(m) {
      label = indicatorLabel(m)
      if (flashing === undefined) render(label)
    },
    flash(text) {
      clearTimeout(flashing)
      render(text)
      flashing = setTimeout(() => {
        flashing = undefined
        render(label)
      }, FLASH_MS)
    },
  }
}
