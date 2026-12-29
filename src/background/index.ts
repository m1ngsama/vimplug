import { readDsl, writeDsl } from '../shared/storage.ts'
import { registrationFor, isDisabled, hostOf, REGISTRATION_ID } from './injection.ts'
import { activateTab, runTabAction, visibleTabs } from './tabs.ts'
import {
  byRecency,
  closedTabs,
  noteActive,
  noteCreated,
  noteDetached,
  noteAttached,
  noteOpen,
  noteMoved,
  noteClosed,
  reopenClosedTab,
  updateTabLog,
} from './tab-log.ts'
import { rankSuggestions, type Suggestion } from './omnibar.ts'
import { disabledHosts } from '../shared/config.ts'
import { toggleSite } from '../shared/dsl/edits.ts'

async function sync(): Promise<void> {
  const reg = registrationFor(__TARGET__, disabledHosts(await readDsl()))
  await chrome.scripting.unregisterContentScripts({ ids: [REGISTRATION_ID] }).catch(() => {})
  await chrome.scripting.registerContentScripts([reg])
}

async function offAt(host: string): Promise<boolean> {
  return host !== '' && isDisabled(disabledHosts(await readDsl()), host)
}

async function refreshBadge(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return
  const off = await offAt(hostOf(tab.url))
  await chrome.action.setBadgeText({ tabId: tab.id, text: off ? 'off' : '' })
}

chrome.action.onClicked.addListener(tab => {
  const host = hostOf(tab.url)
  if (host === '') return
  void (async () => {
    const src = await readDsl()
    await writeDsl(toggleSite(src, host, !isDisabled(disabledHosts(src), host)))
    await refreshBadge(tab)
    if (tab.id !== undefined) await chrome.tabs.reload(tab.id)
  })()
})

function track(...tabs: chrome.tabs.Tab[]): void {
  void updateTabLog(s => tabs.forEach(t => noteOpen(s, t)))
}

interface Position {
  x: number
  y: number
}

const pendingScroll = new Map<number, { url: string; at: Position }>()

async function gotoMark(from: chrome.tabs.Tab, url: string, at: Position): Promise<boolean> {
  const open = (await visibleTabs(from)).find(t => t.url === url)
  if (open?.id === undefined) {
    const created = await chrome.tabs.create({ url, windowId: from.windowId })
    if (created?.id === undefined) return false
    pendingScroll.set(created.id, { url, at })
    return true
  }
  if (!await activateTab(from, open)) return false
  await chrome.tabs.sendMessage(open.id, { type: 'scrollTo', ...at }, { frameId: 0 })
  return true
}

async function start(): Promise<void> {
  track(...(await chrome.tabs.query({})))
  await sync()
}

chrome.tabs.onActivated.addListener(info => {
  void updateTabLog(s => noteActive(s, info.tabId))
  void chrome.tabs.get(info.tabId).then(tab => {
    track(tab)
    return refreshBadge(tab)
  })
})
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.url !== undefined || change.status === 'complete') track(tab)
  if (change.status === 'complete') void refreshBadge(tab)
})
chrome.tabs.onRemoved.addListener(id => {
  pendingScroll.delete(id)
  void updateTabLog(s => noteClosed(s, id))
})
if (!chrome.sessions) {
  chrome.tabs.onCreated.addListener(tab => void updateTabLog(s => noteCreated(s, tab)))
  chrome.tabs.onMoved.addListener((id, move) => void updateTabLog(s => noteMoved(s, id, move)))
  chrome.tabs.onDetached?.addListener((_id, { oldWindowId, oldPosition }) =>
    void updateTabLog(s => noteDetached(s, oldWindowId, oldPosition)),
  )
  chrome.tabs.onAttached?.addListener((id, { newWindowId, newPosition }) =>
    void updateTabLog(s => noteAttached(s, id, newWindowId, newPosition)),
  )
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.action.setBadgeBackgroundColor({ color: '#8a6d1f' })
  void start()
})
chrome.runtime.onStartup.addListener(() => void start())
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'dsl' in changes) void sync()
})

async function collect(from: chrome.tabs.Tab, query: string, bookmarksOnly: boolean): Promise<Suggestion[]> {
  const marks = await (chrome.bookmarks?.search({ query }) ?? Promise.resolve([])).catch(() => [])
  const fromMarks: Suggestion[] = marks.map(b => ({
    kind: 'bookmark',
    title: b.title,
    url: b.url ?? '',
  }))
  if (bookmarksOnly) return fromMarks

  const [tabs, hist] = await Promise.all([
    visibleTabs(from).catch(() => []),
    from.incognito ? [] : chrome.history?.search({ text: query, maxResults: 60 }).catch(() => []) ?? [],
  ])

  return [
    ...tabs.map((t): Suggestion => ({
      kind: 'tab',
      title: t.title ?? '',
      url: t.url ?? '',
      tabId: t.id,
    })),
    ...fromMarks,
    ...hist.map((h): Suggestion => ({
      kind: 'history',
      title: h.title ?? '',
      url: h.url ?? '',
      visits: h.visitCount,
    })),
  ]
}

function messageType(m: unknown): string | null {
  if (typeof m !== 'object' || m === null) return null
  const t = (m as { type?: unknown }).type
  return typeof t === 'string' ? t : null
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const type = messageType(msg)
  const respond = (action: Promise<boolean>) => {
    void action.then(ok => reply({ ok }), () => reply({ ok: false }))
    return true
  }

  if (type === 'suggest') {
    if (!sender.tab) return false
    const query = String((msg as { query?: unknown }).query ?? '')
    const only = (msg as { only?: unknown }).only === 'bookmark'
    void collect(sender.tab, query, only).then(rows => reply({ rows: rankSuggestions(rows, query).slice(0, 20) }))
    return true
  }

  if (type === 'listTabs') {
    const from = sender.tab
    if (!from) return false
    void visibleTabs(from).then(visible => {
      return updateTabLog(s => ({
        tabs: byRecency(visible, s, from.id).map(t => ({ id: t.id, title: t.title ?? '', url: t.url ?? '' })),
        closed: __TARGET__ === 'safari' ? closedTabs(s, from.incognito) : [],
      }))
    }).then(reply, () => reply(null))
    return true
  }

  if (type === 'activateTab' || (__TARGET__ === 'safari' && type === 'reopenClosedTab')) {
    const id = (msg as { id?: unknown }).id
    if (!sender.tab || typeof id !== 'number' || !Number.isSafeInteger(id)) {
      reply({ ok: false })
      return true
    }
    const from = sender.tab
    return respond(type === 'activateTab'
      ? chrome.tabs.get(id).then(target => activateTab(from, target))
      : reopenClosedTab(from, id))
  }

  if (type === 'openUrl') {
    const url = String((msg as { url?: unknown }).url ?? '')
    const active = (msg as { active?: unknown }).active !== false
    if (!url || !sender.tab) {
      reply({ ok: false })
      return true
    }
    return respond(chrome.tabs.create({ url, windowId: sender.tab.windowId, active }).then(Boolean))
  }

  if (type === 'runAction') {
    const id = String((msg as { id?: unknown }).id ?? '')
    const count = Number((msg as { count?: unknown }).count ?? 1) || 1
    const tab = sender.tab
    return respond(tab ? runTabAction(id, tab, count) : Promise.resolve(false))
  }

  if (type === 'savePrivateMark' || type === 'getPrivateMark') {
    const { key, position } = msg as { key?: unknown; position?: unknown }
    if (!sender.tab?.incognito || typeof key !== 'string' || !key.startsWith('mark:')) return false
    if (type === 'savePrivateMark') {
      return respond(chrome.storage.session.set({ [key]: position }).then(() => true))
    }
    void chrome.storage.session.get(key).then(
      data => reply({ position: data[key] }),
      () => reply({ ok: false }),
    )
    return true
  }

  if (type === 'gotoMark') {
    const m = msg as { url?: unknown; x?: unknown; y?: unknown }
    if (!sender.tab || typeof m.url !== 'string') return false
    return respond(gotoMark(sender.tab, m.url, { x: Number(m.x) || 0, y: Number(m.y) || 0 }))
  }

  if (type === 'focusTop') {
    const id = sender.tab?.id
    if (id !== undefined)
      void chrome.tabs.sendMessage(id, { type: 'focusTop' }, { frameId: 0 }).catch(() => {})
    reply({ ok: true })
    return true
  }

  if (type === 'getDsl') {
    const id = sender.frameId === 0 ? sender.tab?.id : undefined
    const pending = id === undefined ? undefined : pendingScroll.get(id)
    const scroll = pending && pending.url === sender.url ? pending.at : undefined
    if (id !== undefined) pendingScroll.delete(id)
    void readDsl().then(
      dsl => reply({ dsl, scroll, incognito: sender.tab?.incognito !== false }),
      () => reply(null),
    )
    return true
  }

  if (type === 'siteEnabled') {
    const host = String((msg as { host?: unknown }).host ?? '')
    void readDsl().then(src => reply({ enabled: !isDisabled(disabledHosts(src), host) }))
    return true
  }

  return false
})
