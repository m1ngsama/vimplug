import { DETECTORS } from './detectors/index.ts'
import type { Mode } from './mode.ts'

const DATE_INPUT = new Set(['date', 'datetime-local', 'month', 'time', 'week'])
const TYPING_INPUT = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', ''])

export function deepActiveElement(root: Document | ShadowRoot): Element | null {
  const el = root.activeElement
  if (!el) return null
  const shadow = (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot
  return shadow?.activeElement ? deepActiveElement(shadow) : el
}

export function activeDialog(origin = deepActiveElement(document)): Element | null {
  for (let el = origin; el;) {
    const dialog = el.closest('dialog:modal')
    if (dialog) return dialog
    const root = el.getRootNode()
    if (!(root instanceof ShadowRoot)) break
    el = root.host
  }
  return !origin || origin === document.body ? document.querySelector('dialog:modal') : null
}

export function isEditable(el: Element | null): boolean {
  if (!el) return false

  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') return TYPING_INPUT.has(((el as HTMLInputElement).type ?? '').toLowerCase())
  if ((el as HTMLElement).isContentEditable) return true

  const role = el.getAttribute?.('role')
  if (role === 'textbox' || role === 'searchbox' || role === 'combobox') return true

  return DETECTORS.some(d => d(el))
}

export function modeForFocus(el: Element | null): Mode {
  if (el?.tagName === 'INPUT' && DATE_INPUT.has((el as HTMLInputElement).type)) return 'insert'
  return isEditable(el) ? 'insert' : 'normal'
}

export function ownsEscape(el: Element): boolean {
  return el.getAttribute('aria-expanded') === 'true' ||
    el.closest?.('[role="combobox"][aria-expanded="true"]') != null ||
    DETECTORS.some(d => d(el))
}
