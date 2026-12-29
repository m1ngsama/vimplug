import { activeDialog, deepActiveElement, isEditable } from '../focus.ts'

function isLocked(el: Element): boolean {
  const field = el as HTMLInputElement
  return Boolean(field.disabled || field.readOnly) ||
    el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-readonly') === 'true'
}

export function nthTextField(
  els: Iterable<Element>,
  isVisible: (el: Element) => boolean,
  n: number,
): Element | null {
  if (n < 1) return null
  let last: Element | null = null
  for (const el of els) {
    if (!isEditable(el) || isLocked(el) || !isVisible(el)) continue
    last = el
    if (--n === 0) break
  }
  return last
}

export function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

function* fields(root: Node): Iterable<Element> {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node as Element
    if (el.matches('input, textarea, [contenteditable]')) yield el
    if (el.shadowRoot) yield* fields(el.shadowRoot)
  }
}

function available(el: Element): boolean {
  if (el.matches(':disabled') || !onScreen(el) || getComputedStyle(el).visibility !== 'visible') return false
  let node: Element | null = el
  while (node) {
    if (node.hasAttribute('inert') || getComputedStyle(node).opacity === '0') return false
    node = node.assignedSlot ?? node.parentElement ?? (node.parentNode as ShadowRoot | null)?.host ?? null
  }
  return true
}

export function runFocusInput(action: string, count = 1): boolean {
  if (action !== 'focusInput') return false
  const target = nthTextField(fields(activeDialog() ?? document), available, count)
  if (!(target instanceof HTMLElement)) return false
  target.focus()
  return deepActiveElement(document) === target
}
