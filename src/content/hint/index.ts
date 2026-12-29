import { generateLabels, spread } from './labels.ts'
import { collectTargets, groupTargets, linkOf, positionOf, reachable } from './collect.ts'
import { hintText, filterHints } from './text.ts'
import { applyTheme, type Tokens } from '../../shared/theme.ts'
import { styleShadow } from '../shadow-style.ts'

export interface HintSession {
  feed(ch: string, shift?: boolean): void
  back(): void
  confirm(): void
  cancel(): void
}

interface Item {
  label: string
  text: string
  el: Element
  group: Element[]
  position: { x: number; y: number }
  url: string | null
  node: HTMLElement
}

const groupText = (group: Element[]) => group.map(hintText).join('\n')

function displaced(item: Item): boolean {
  if (!item.el.isConnected) return true
  const { x, y } = positionOf(item.el)
  return Math.abs(x - item.position.x) > 1 || Math.abs(y - item.position.y) > 1
}

function scrollRoots(items: Item[]): Set<EventTarget> {
  const roots = new Set<EventTarget>([window])
  for (const item of items) {
    let el: Element | null = item.el
    while (el) {
      const root = el.getRootNode() as Document | ShadowRoot
      if (root === document || roots.has(root)) break
      roots.add(root)
      el = 'host' in root ? root.host : root.defaultView?.frameElement ?? null
    }
  }
  return roots
}

const STYLE = `
.h {
  position: fixed;
  z-index: 2147483647;
  background: var(--vp-accent);
  color: var(--vp-accent-fg);
  border: 1px solid color-mix(in srgb, var(--vp-accent-fg) 45%, var(--vp-accent));
  border-radius: 3px;
  padding: 0 3px;
  font: bold 11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  text-transform: uppercase;
  pointer-events: none;
  white-space: nowrap;
  transform-origin: 0 0;
  transition: opacity 90ms ease, transform 90ms ease, background-color 90ms ease;
}
.h .done { opacity: .4 }
.h[data-off] {
  opacity: .35;
  transform: scale(.92);
  background: color-mix(in srgb, var(--vp-accent) 35%, transparent);
}
.h[data-hit] { box-shadow: 0 0 0 2px color-mix(in srgb, var(--vp-accent) 45%, transparent) }
.h[data-selected] { background: var(--vp-accent-fg); color: var(--vp-accent) }
.status {
  position: fixed; left: 12px; bottom: 12px; padding: 4px 10px; border-radius: 6px;
  background: var(--vp-bg); color: var(--vp-fg); font: 13px/1.5 system-ui;
  width: max-content; max-width: calc(100vw - 44px);
}
@media (prefers-reduced-motion: reduce) { .h { transition: none } }
`

const FOCUSABLE = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IFRAME'])
const SETTLE_MS = 200
// The size .h renders at: 11px bold monospace, 3px padding and a 1px border each side.
const LABEL_CHAR_PX = 7
const LABEL_PAD_PX = 8
const LABEL_HEIGHT_PX = 19

function pointAt(el: Element) {
  const r = el.getBoundingClientRect()
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX: r.left + r.width / 2,
    clientY: r.top + r.height / 2,
  }
}

function hover(el: Element): void {
  const base = pointAt(el)
  const entering = { ...base, bubbles: false }
  el.dispatchEvent(new PointerEvent('pointerover', base))
  el.dispatchEvent(new PointerEvent('pointerenter', entering))
  el.dispatchEvent(new MouseEvent('mouseover', base))
  el.dispatchEvent(new MouseEvent('mouseenter', entering))
  el.dispatchEvent(new PointerEvent('pointermove', base))
  el.dispatchEvent(new MouseEvent('mousemove', base))
}

function realClick(el: Element): void {
  const base = pointAt(el)
  const down = { ...base, button: 0, buttons: 1 }

  el.dispatchEvent(new PointerEvent('pointerover', base))
  el.dispatchEvent(new MouseEvent('mouseover', base))
  el.dispatchEvent(new PointerEvent('pointerdown', down))
  el.dispatchEvent(new MouseEvent('mousedown', down))
  ;(el as HTMLElement).focus?.()
  el.dispatchEvent(new PointerEvent('pointerup', base))
  el.dispatchEvent(new MouseEvent('mouseup', base))
  ;(el as HTMLElement).click()
}

export interface HintOptions {
  chars: string
  confirmText: boolean
  newTab: boolean
  copy: boolean
  keep: boolean
  hover: boolean
  theme: Tokens
  open(url: string, newTab: boolean, background?: boolean): void
  notify(text: string): void
  onEnd(): void
  targets?: Element[]
  choosePane?(el: Element): void
}

function linkTarget(el: Element, copy: boolean): string | null {
  const url = linkOf(el)
  return url && (copy || /^https?:\/\//i.test(url)) ? url : null
}

function copyLinks(urls: string[], notify: HintOptions['notify']): void {
  if (!navigator.clipboard) return notify('Clipboard unavailable on this page')
  navigator.clipboard.writeText(urls.join('\n')).then(
    () => notify(urls.length === 1 ? 'Copied link' : `Copied ${urls.length} links`),
    () => notify('Copy failed'),
  )
}

function activate(el: Element, o: HintOptions, shifted: boolean): void {
  if (o.choosePane) return o.choosePane(el)
  if (o.hover) return hover(el)
  const url = linkOf(el)
  if ((o.newTab || shifted) && url) {
    o.open(url, true, shifted)
    return
  }
  if (FOCUSABLE.has(el.tagName) || (el as HTMLElement).isContentEditable) {
    ;(el as HTMLElement).focus()
    return
  }
  realClick(el)
}

export function startHint(o: HintOptions): HintSession | null {
  const linksOnly = o.copy || o.keep
  const targets = o.targets ?? collectTargets(
    document,
    linksOnly ? el => linkTarget(el, o.copy) !== null : undefined,
  )
  if (targets.length === 0) return null

  const groups = groupTargets(targets)
  const labels = generateLabels(groups.length, o.chars)
  if (labels.length === 0) return null

  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;inset:0 auto auto 0;width:0;height:0;margin:0;' +
    'padding:0;border:0;overflow:visible;pointer-events:none;z-index:2147483647'
  const shadow = host.attachShadow({ mode: 'closed' })
  styleShadow(shadow, STYLE)

  const positions = groups.map(group => positionOf(group[0]!))
  const places = spread(
    positions.map((at, i) => ({
      ...at,
      w: labels[i]!.length * LABEL_CHAR_PX + LABEL_PAD_PX,
      h: LABEL_HEIGHT_PX,
    })),
    innerWidth,
    innerHeight,
  )

  const items: Item[] = groups.map((group, i) => {
    const el = group[0]!
    const node = document.createElement('span')
    node.className = 'h'
    node.textContent = labels[i]!
    node.style.top = `${places[i]!.y}px`
    node.style.left = `${places[i]!.x}px`
    shadow.append(node)
    return {
      label: labels[i]!, text: groupText(group), el, group, node,
      position: positions[i]!, url: linkOf(el),
    }
  })

  const batch = o.copy && o.keep ? new Map<string, HTMLElement>() : null
  const status = batch ? document.createElement('div') : null
  if (status) {
    status.className = 'status'
    status.textContent = 'Select links · Enter to copy · Esc to cancel'
    shadow.append(status)
  }

  applyTheme(host, o.theme)
  document.body.append(host)
  // A page dialog or popover paints above even the largest z-index.
  if (typeof host.showPopover === 'function') {
    host.popover = 'manual'
    host.showPopover()
    if (!host.matches(':popover-open')) host.removeAttribute('popover')
  }

  let typed = ''
  const shifts: boolean[] = []
  let settling: ReturnType<typeof setTimeout> | undefined

  const invalidate = () => o.onEnd()
  // The last frame of a halted scroll still reports its event after the hints are drawn.
  const drawnAt = [scrollX, scrollY]
  const moved = () => {
    if (scrollX !== drawnAt[0] || scrollY !== drawnAt[1] || items.some(displaced)) invalidate()
  }
  const roots = scrollRoots(items)
  for (const root of roots) root.addEventListener('scroll', moved, { passive: true, capture: true })
  window.addEventListener('resize', invalidate, { passive: true })

  const cleanup = () => {
    clearTimeout(settling)
    for (const root of roots) root.removeEventListener('scroll', moved, true)
    window.removeEventListener('resize', invalidate)
    host.remove()
  }

  const fire = (item: Item): void => {
    const { el, url } = item
    if (displaced(item) || !reachable(el) || linkOf(el) !== url || groupText(item.group) !== item.text) {
      o.notify(linksOnly ? 'Link no longer available' : 'Target changed')
      return o.onEnd()
    }
    if (linksOnly) {
      if (!url) return o.onEnd()
      if (batch && status) {
        const previous = batch.get(url)
        if (previous) {
          batch.delete(url)
          previous.removeAttribute('data-selected')
        } else {
          batch.set(url, item.node)
          item.node.setAttribute('data-selected', '')
        }
        status.textContent = `${batch.size} selected · Enter to copy · Esc to cancel`
      } else if (o.copy) {
        copyLinks([url], o.notify)
        return o.onEnd()
      } else o.open(url, true, true)
      typed = ''
      shifts.length = 0
      return show()
    }
    cleanup()
    activate(el, o, shifts.includes(true))
    o.onEnd()
  }

  const plain = (i: Item) => {
    if (i.node.firstElementChild) i.node.textContent = i.label
  }

  const show = () => {
    clearTimeout(settling)
    const result = filterHints(items, typed)
    if (typed === '' || result.kind === 'none') {
      for (const i of items) {
        i.node.removeAttribute('data-off')
        i.node.removeAttribute('data-hit')
        plain(i)
      }
      return
    }
    if (result.kind === 'match') return fire(items[result.index]!)

    const live = new Set(result.indexes)
    items.forEach((i, n) => {
      i.node.toggleAttribute('data-off', !live.has(n))
      i.node.toggleAttribute('data-hit', live.has(n) && result.by === 'text')
      if (!live.has(n) || result.by === 'text') return plain(i)
      const done = document.createElement('span')
      done.className = 'done'
      done.textContent = i.label.slice(0, typed.length)
      const rest = document.createElement('span')
      rest.textContent = i.label.slice(typed.length)
      i.node.replaceChildren(done, rest)
    })

    if (result.indexes.length === 1) {
      // A label prefix waits for the rest of the label: a truncated label set can leave one label under a letter.
      if (result.by === 'text' && !o.confirmText) {
        const only = items[result.indexes[0]!]!
        settling = setTimeout(() => fire(only), SETTLE_MS)
      }
    }
  }

  return {
    cancel: cleanup,
    feed(ch: string, shift = false) {
      const next = typed + ch.toLowerCase()
      if (filterHints(items, next).kind === 'none') return
      typed = next
      shifts.push(shift || ch !== ch.toLowerCase())
      show()
    },
    back() {
      if (typed === '') return o.onEnd()
      typed = typed.slice(0, -1)
      shifts.pop()
      show()
    },
    confirm() {
      if (batch && typed === '' && batch.size) {
        copyLinks([...batch.keys()], o.notify)
        return o.onEnd()
      }
      const result = filterHints(items, typed)
      if (typed !== '' && result.kind === 'filter') fire(items[result.indexes[0]!]!)
    },
  }
}
