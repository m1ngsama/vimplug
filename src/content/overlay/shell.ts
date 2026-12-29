import { filterRows, type Row } from './filter.ts'
import { applyTheme, type Tokens } from '../../shared/theme.ts'
import { styleShadow } from '../shadow-style.ts'
import { activeDialog, deepActiveElement } from '../focus.ts'
import { fromInputMethod } from '../composition.ts'

export interface Overlay {
  close(): void
  setRows(rows: Row[]): void
  setStatus(text: string): void
}

export type CloseReason = 'cancel' | 'pick' | 'submit'

interface OverlayConfig {
  placeholder: string
  value?: string
  rows: Row[]
  onPick(value: string, query: string, shift: boolean): void
  onClose(reason: CloseReason): void
  onInput?(query: string): void
  onSubmit?(query: string): void
  history?: string[]
  live?: boolean
  compose?(rows: Row[], query: string): Row[]
  theme: Tokens
}

const STYLE = `
:host { all: initial }
.wrap {
  position: fixed; inset: 0; z-index: 2147483647;
  display: flex; justify-content: center; align-items: flex-start;
  padding-top: 12vh; background: var(--vp-scrim);
  font: 14px/1.5 ui-sans-serif, -apple-system, system-ui, sans-serif;
}
.panel {
  width: min(680px, 92vw); background: var(--vp-bg); color: var(--vp-fg);
  border-radius: 10px; box-shadow: 0 18px 48px rgba(0,0,0,.32); overflow: hidden;
}
input {
  width: 100%; box-sizing: border-box; border: 0; outline: 0;
  padding: 14px 16px; font: inherit; font-size: 15px;
  background: transparent; color: inherit;
}
.status { padding: 0 16px 10px; font-size: 12px; color: var(--vp-muted) }
.status:empty { display: none }
ul { list-style: none; margin: 0; padding: 0; max-height: 46vh; overflow-y: auto;
     border-top: 1px solid var(--vp-border) }
li { padding: 8px 16px; cursor: pointer }
li[aria-selected="true"] { background: color-mix(in srgb, var(--vp-accent) 22%, var(--vp-bg)) }
.sub { display: block; font-size: 12px; color: var(--vp-muted);
       overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
`

export function openOverlay(cfg: OverlayConfig): Overlay {
  const host = document.createElement('div')
  host.dataset.vimplugUi = ''
  const shadow = host.attachShadow({ mode: 'closed' })

  styleShadow(shadow, STYLE)
  const wrap = document.createElement('div')
  wrap.className = 'wrap'
  const panel = document.createElement('div')
  panel.className = 'panel'
  const input = document.createElement('input')
  input.placeholder = cfg.placeholder
  input.value = cfg.value ?? ''
  const status = document.createElement('div')
  status.className = 'status'
  const list = document.createElement('ul')

  for (const type of ['keydown', 'keypress', 'keyup', 'input']) {
    host.addEventListener(type, e => e.stopPropagation())
  }

  panel.append(input, status, list)
  wrap.append(panel)
  shadow.append(wrap)
  applyTheme(host, cfg.theme)
  const origin = deepActiveElement(document)
  const dialog = activeDialog(origin)
  const container = dialog ?? document.body
  container.append(host)

  let shown: Row[] = cfg.rows
  let cursor = 0
  let closed = false

  const close = (reason: CloseReason = 'cancel') => {
    if (closed) return
    closed = true
    dialog?.removeEventListener('close', cancel)
    document.removeEventListener('keydown', guard, true)
    if (dialog?.matches(':modal') && origin instanceof HTMLElement) origin.focus({ preventScroll: true })
    host.remove()
    cfg.onClose(reason)
  }
  const cancel = () => close()
  dialog?.addEventListener('close', cancel)

  let rows = cfg.rows
  const render = () => {
    const base = cfg.live ? rows : filterRows(rows, input.value)
    shown = cfg.compose ? cfg.compose(base, input.value) : base
    cursor = Math.min(cursor, Math.max(0, shown.length - 1))
    list.replaceChildren(
      ...shown.map((r, i) => {
        const li = document.createElement('li')
        li.setAttribute('aria-selected', String(i === cursor))
        li.textContent = r.label
        if (r.sub) {
          const sub = document.createElement('span')
          sub.className = 'sub'
          sub.textContent = r.sub
          li.append(sub)
        }
        li.addEventListener('mousedown', e => {
          e.preventDefault()
          close('pick')
          cfg.onPick(r.value, input.value, false)
        })
        return li
      }),
    )
  }

  input.addEventListener('input', () => {
    render()
    cfg.onInput?.(input.value)
  })

  let recalled = -1
  const recall = (step: 1 | -1) => {
    const past = cfg.history ?? []
    recalled = Math.max(-1, Math.min(recalled + step, past.length - 1))
    input.value = past[recalled] ?? ''
    render()
    cfg.onInput?.(input.value)
  }

  input.addEventListener('keydown', e => {
    if (fromInputMethod(e)) return
    if (cfg.history && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      recall(e.key === 'ArrowUp' ? 1 : -1)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey) || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      cursor = Math.min(cursor + 1, shown.length - 1)
      render()
      return
    }
    if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey) || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      cursor = Math.max(cursor - 1, 0)
      render()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const row = shown[cursor]
      if (row) {
        close('pick')
        cfg.onPick(row.value, input.value, e.shiftKey)
        return
      }
      if (cfg.onSubmit) {
        const query = input.value
        close('submit')
        cfg.onSubmit(query)
      }
    }
  })

  input.addEventListener('blur', () => {
    if (closed) return
    setTimeout(() => {
      if (!closed) input.focus()
    }, 0)
  })

  const guard = (e: KeyboardEvent) => {
    if (closed || e.target === host || e.composedPath().includes(host)) return
    if (!host.isConnected || (dialog && !dialog.matches(':modal'))) return close()
    e.preventDefault()
    e.stopImmediatePropagation()
    input.focus()
  }
  document.addEventListener('keydown', guard, true)

  wrap.addEventListener('mousedown', e => {
    if (e.target === wrap) close()
  })

  render()
  input.focus()

  return {
    close,
    setStatus(text: string) {
      status.textContent = text
    },
    setRows(next: Row[]) {
      if (closed) return
      rows = next
      cursor = 0
      render()
    },
  }
}
