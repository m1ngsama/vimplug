import { collectMatches, stepIndex, type Span } from './matches.ts'
import { isScrollArea } from '../actions/scroll-target.ts'
import type { Tokens } from '../../shared/theme.ts'

const ALL = 'vimplug-find'
const CURRENT = 'vimplug-find-current'
const STYLE_ID = 'vimplug-find-style'
// Large spreads can exceed the engine's argument limit. Keep the current match in the painted batch.
const PAINT_BATCH = 1000

const style = (t: Tokens) => `
::highlight(${ALL}) { background: ${t.match}; color: ${t.accentFg} }
::highlight(${CURRENT}) { background: ${t.matchCurrent}; color: ${t.accentFg} }
`

interface Piece {
  node: Text
  start: number
}

const INLINE = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DATA', 'DFN', 'EM', 'I', 'KBD',
  'LABEL', 'MARK', 'OUTPUT', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP',
  'TIME', 'U', 'VAR', 'WBR',
])

function blockOf(node: Text): Element | null {
  let el = node.parentElement
  while (el && INLINE.has(el.tagName)) el = el.parentElement
  return el
}

function walk(): { text: string; pieces: Piece[] } {
  const rendered = new Map<Element, boolean>()
  const pieces: Piece[] = []
  let text = ''
  let lastBlock: Node | null = null
  const visit = (root: HTMLElement | ShadowRoot) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n instanceof Element) {
        if (n.shadowRoot) visit(n.shadowRoot)
        continue
      }
      const node = n as Text
      const parent = node.parentElement ?? (root instanceof ShadowRoot ? root.host : root)
      let shown = rendered.get(parent)
      if (shown === undefined) rendered.set(parent, (shown = parent.getClientRects().length > 0))
      if (!shown) continue
      const block = blockOf(node) ?? root
      if (lastBlock !== null && block !== lastBlock) text += '\n'
      lastBlock = block
      pieces.push({ node, start: text.length })
      text += node.data
    }
  }
  visit(document.body)
  return { text, pieces }
}

function toRanges(pieces: Piece[], spans: Span[]): Range[] {
  const ranges: Range[] = []
  let i = 0
  const at = (offset: number, inclusive: boolean) => {
    while (offset > pieces[i]!.start + pieces[i]!.node.data.length - (inclusive ? 0 : 1)) i += 1
    return pieces[i]!
  }
  for (const s of spans) {
    const range = document.createRange()
    const start = at(s.start, false)
    range.setStart(start.node, s.start - start.start)
    const end = at(s.end, true)
    range.setEnd(end.node, s.end - end.start)
    ranges.push(range)
  }
  return ranges
}

export interface FindSession {
  readonly active: boolean
  search(query: string, from?: Range): number
  step(dir: 1 | -1): { index: number; total: number } | null
  select(): void
  prepare(): void
  clear(): void
}

export function createFind(theme: Tokens): FindSession {
  const highlights = typeof Highlight === 'undefined' ? undefined : (
    CSS as unknown as { highlights?: Map<string, unknown> & { delete(k: string): void } }
  ).highlights

  let sheet: HTMLStyleElement | null = null
  let ranges: Range[] = []
  let index = 0

  // Adding or removing any stylesheet restyles the whole page (110ms on a long Wikipedia article), so it goes in once and stays.
  const prepare = () => {
    if (!highlights || sheet?.isConnected) return
    sheet = document.createElement('style')
    sheet.id = STYLE_ID
    sheet.textContent = style(theme)
    document.head.append(sheet)
  }

  let paintedStart = -1
  let shared: CSSStyleSheet | null = null
  const paint = () => {
    if (!highlights) return
    if (ranges.length === 0) {
      highlights.delete(ALL)
      highlights.delete(CURRENT)
      return
    }
    const start = index - index % PAINT_BATCH
    if (paintedStart !== start) {
      const batch = ranges.slice(start, start + PAINT_BATCH)
      const roots = new Set<ShadowRoot>()
      for (const range of batch) {
        const root = range.startContainer.getRootNode()
        if (root instanceof ShadowRoot) roots.add(root)
      }
      for (const root of roots) {
        if (!shared) {
          shared = new CSSStyleSheet()
          shared.replaceSync(style(theme))
        }
        if (!root.adoptedStyleSheets.includes(shared))
          root.adoptedStyleSheets = [...root.adoptedStyleSheets, shared]
      }
      highlights.set(ALL, new Highlight(...batch))
      paintedStart = start
    }
    const cur = ranges[index]
    if (cur) highlights.set(CURRENT, new Highlight(cur))
  }

  const origins = new Map<Element, ScrollToOptions>()
  const restorePanes = () => {
    for (const [pane, position] of origins) {
      if (pane.isConnected) pane.scrollTo(position)
    }
    origins.clear()
  }

  const reveal = () => {
    const cur = ranges[index]
    if (!cur) return
    let rect = cur.getBoundingClientRect()
    if (!rect.width && !rect.height) return

    // Reveal from the innermost pane out, crossing open shadow boundaries.
    let node: Node | null = cur.startContainer
    while (node) {
      node = node instanceof ShadowRoot ? node.host : node.parentNode
      if (!(node instanceof Element) || !isScrollArea(node)) continue
      const box = node.getBoundingClientRect()
      const y = rect.top - box.top - node.clientTop
      const x = rect.left - box.left - node.clientLeft
      const top = y < 0 || y + rect.height > node.clientHeight ? y - node.clientHeight / 3 : 0
      const left = x < 0 || x + rect.width > node.clientWidth ? x : 0
      if (!top && !left) continue
      if (!origins.has(node)) {
        origins.set(node, { top: node.scrollTop, left: node.scrollLeft, behavior: 'instant' })
      }
      node.scrollBy({ top, left, behavior: 'instant' })
      rect = cur.getBoundingClientRect()
    }
    window.scrollBy({
      top: rect.top - window.innerHeight / 3,
      behavior: 'instant',
    })
  }

  const select = () => {
    origins.clear()
    const cur = ranges[index]
    const sel = getSelection()
    if (!cur || !sel) return
    sel.removeAllRanges()
    sel.addRange(cur.cloneRange())
  }

  return {
    get active() {
      return ranges.length > 0
    },
    select,
    prepare,
    search(query: string, from?: Range): number {
      prepare()
      const { text, pieces } = walk()
      ranges = toRanges(pieces, collectMatches(text, query))
      index = 0
      if (from) {
        const root = from.startContainer.getRootNode()
        const at = ranges.findIndex(r =>
          r.startContainer.getRootNode() === root && r.compareBoundaryPoints(Range.START_TO_START, from) >= 0,
        )
        if (at >= 0) index = at
      }
      paintedStart = -1
      paint()
      if (ranges.length > 0) reveal()
      else restorePanes()
      return ranges.length
    },
    step(dir: 1 | -1) {
      if (ranges.length === 0) return null
      index = stepIndex(index, ranges.length, dir)
      paint()
      reveal()
      select()
      return { index, total: ranges.length }
    },
    clear() {
      const sel = getSelection()
      const cur = ranges[index]
      if (cur && sel?.rangeCount === 1) {
        const selected = sel.getRangeAt(0)
        if (cur.startContainer === selected.startContainer && cur.startOffset === selected.startOffset &&
            cur.endContainer === selected.endContainer && cur.endOffset === selected.endOffset)
          sel.removeAllRanges()
      }
      restorePanes()
      ranges = []
      highlights?.delete(ALL)
      highlights?.delete(CURRENT)
    },
  }
}
