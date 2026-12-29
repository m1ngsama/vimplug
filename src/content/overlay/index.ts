import { openOverlay, type Overlay, type CloseReason } from './shell.ts'
import { helpRows } from './help.ts'
import { paletteRows } from './palette.ts'
import { rankTabRows, type Row } from './filter.ts'
import type { Binding } from '../../shared/matcher.ts'
import type { Tokens } from '../../shared/theme.ts'
import { clipboardTarget, looksLikeUrl } from '../actions/clipboard.ts'
import { openTarget, requestTab } from '../actions/index.ts'
import { matchSummary } from '../find/matches.ts'
import { findHistory, rememberFind } from '../find/history.ts'

export type OverlayKind = 'help' | 'open' | 'edit' | 'tabs' | 'palette' | 'find' | 'bookmarks'

interface Suggested {
  kind: 'tab' | 'bookmark' | 'history'
  title: string
  url: string
  tabId?: number
}

const LABEL: Record<Suggested['kind'], string> = {
  tab: 'tab',
  bookmark: 'bookmark',
  history: 'history',
}

async function suggest(query: string, only?: 'bookmark'): Promise<Row[]> {
  const res = await chrome.runtime.sendMessage({ type: 'suggest', query, only }).catch(() => null)
  const rows = (res as { rows?: Suggested[] } | null)?.rows ?? []
  return rows.map(r => ({
    label: r.title || r.url,
    sub: `${LABEL[r.kind]}  ${r.url}`,
    value: r.tabId === undefined ? `url:${r.url}` : `activateTab:${r.tabId}`,
  }))
}

interface TabList {
  tabs: Array<{ id?: number; title: string; url: string }>
  closed?: Array<{ id: number; url: string }>
}

function pickTab(value: string, notify: (text: string) => void): void {
  const [type, id] = value.split(':')
  requestTab({ type, id: Number(id) }, () => notify(
    type === 'reopenClosedTab' ? 'Could not reopen this tab' : 'Could not switch to this tab',
  ))
}

function tabSearch(
  theme: Tokens,
  onClose: (reason: CloseReason) => void,
  notify: (text: string) => void,
): Overlay {
  let closed: Row[] | undefined
  const overlay = openOverlay({
    placeholder: __TARGET__ === 'safari'
      ? 'Search open tabs or type :closed to reopen a tab'
      : 'Search open tabs',
    rows: [],
    live: true,
    compose: (rows, query) => {
      if (!closed) return []
      const match = __TARGET__ === 'safari' ? /^:closed(?:\s+(.*))?$/i.exec(query) : null
      if (match) {
        const hits = rankTabRows(closed, match[1] ?? '')
        overlay.setStatus(hits.length ? 'Press Enter to reopen a closed tab' : 'No matching closed tabs')
        return hits
      }
      overlay.setStatus('')
      return rankTabRows(rows, query)
    },
    onPick: value => pickTab(value, notify),
    onClose,
    theme,
  })
  const failed = () => overlay.setStatus('Could not load tabs')
  void chrome.runtime.sendMessage({ type: 'listTabs' }).then(result => {
    const data = result as TabList | null
    if (!data) return failed()
    closed = (data.closed ?? []).map(t => ({ label: t.url, value: `reopenClosedTab:${t.id}` }))
    overlay.setRows(data.tabs
      .filter(t => t.id !== undefined)
      .map(t => ({ label: t.title || t.url, sub: t.url, value: `activateTab:${t.id}` })))
  }, failed)
  return overlay
}

export function startOverlay(
  kind: OverlayKind,
  bindings: Binding[],
  searchEngine: string,
  onClose: (reason: CloseReason) => void,
  runById: (id: string) => void,
  theme: Tokens,
  onFind: (query: string) => number,
  notify: (text: string) => void,
  newTab = false,
): Overlay {
  if (kind === 'find') {
    const panel = openOverlay({
      placeholder: 'Find in page',
      rows: [],
      onInput: query => {
        const found = onFind(query)
        panel.setStatus(query === '' ? '' : matchSummary(found))
      },
      onPick: () => {},
      onSubmit: rememberFind,
      history: findHistory(),
      onClose,
      theme,
    })
    return panel
  }

  if (kind === 'palette') {
    return openOverlay({
      placeholder: 'Run an action',
      rows: paletteRows(bindings),
      onPick: runById,
      onClose,
      theme,
    })
  }

  if (kind === 'help') {
    return openOverlay({
      placeholder: 'Filter keys',
      rows: helpRows(bindings),
      onPick: () => {},
      onClose,
      theme,
    })
  }

  if (kind === 'tabs') return tabSearch(theme, onClose, notify)

  const bookmarksOnly = kind === 'bookmarks'
  const initial = kind === 'edit' ? location.href : ''
  const pick = (value: string, shift: boolean) => {
    if (value.startsWith('activateTab:')) return pickTab(value, notify)
    const raw = value.startsWith('url:') || value.startsWith('raw:') ? value.slice(4) : value
    const url = clipboardTarget(raw, searchEngine)
    if (url) openTarget(url, shift || newTab, false, notify)
  }

  let request = 0
  let rowsFor: string | undefined
  const refresh = async (query: string) => {
    const id = ++request
    rowsFor = undefined
    const rows = await suggest(query, bookmarksOnly ? 'bookmark' : undefined)
    if (id !== request) return
    rowsFor = query
    overlay.setRows(rows)
  }

  const withRaw = (rows: Row[], query: string): Row[] => {
    if (rowsFor !== query) rows = []
    const raw = query.trim()
    if (raw === '' || bookmarksOnly) return rows
    if (looksLikeUrl(raw)) return [{ label: raw, sub: 'open', value: `raw:${raw}` }, ...rows]
    return [...rows, { label: `Search for ${raw}`, sub: 'search', value: `raw:${raw}` }]
  }

  const overlay = openOverlay({
    placeholder: bookmarksOnly ? 'Search bookmarks' : 'Open URL, search, or jump to a page',
    rows: [],
    value: initial,
    live: true,
    compose: withRaw,
    onInput: refresh,
    onPick: (value, _query, shift) => pick(value, shift),
    onClose,
    theme,
  })

  void refresh(initial)
  return overlay
}
