type Tab = chrome.tabs.Tab

interface ClosedTab {
  url: string
  index: number
  windowId: number
  incognito: boolean
}

interface State {
  open: Record<number, ClosedTab>
  closed: Array<ClosedTab & { id: number }>
  recent: number[]
}

export const CLOSED_LIMIT = 25

export function emptyState(): State {
  return { open: {}, closed: [], recent: [] }
}

export function noteOpen(s: State, tab: Tab): void {
  if (tab.id === undefined) return
  s.open[tab.id] = {
    url: tab.url || s.open[tab.id]?.url || '',
    index: tab.index,
    windowId: tab.windowId,
    incognito: tab.incognito,
  }
}

export function noteActive(s: State, tabId: number): void {
  s.recent = [tabId, ...s.recent.filter(id => id !== tabId)]
}

export function previousTab(s: State, current: number, available?: ReadonlySet<number>): number | undefined {
  return s.recent.find(id => id !== current && (!available || available.has(id)))
}

export function byRecency(tabs: Tab[], s: State, current: number | undefined): Tab[] {
  const order = new Map(s.recent.map((id, i) => [id, i]))
  const rank = (t: Tab) => t.id === current ? Infinity : order.get(t.id ?? -1) ?? s.recent.length
  return tabs.toSorted((a, b) => rank(a) - rank(b))
}

// Inserting or removing a tab shifts its neighbours as if it moved from or to infinity.
function shift(s: State, windowId: number, fromIndex: number, toIndex: number): void {
  for (const tab of Object.values(s.open)) {
    if (tab.windowId !== windowId) continue
    if (fromIndex < tab.index && tab.index <= toIndex) tab.index--
    else if (toIndex <= tab.index && tab.index < fromIndex) tab.index++
  }
}

export function noteCreated(s: State, tab: Tab): void {
  shift(s, tab.windowId, Infinity, tab.index)
  noteOpen(s, tab)
}

export function noteMoved(s: State, tabId: number, move: chrome.tabs.MoveInfo): void {
  shift(s, move.windowId, move.fromIndex, move.toIndex)
  const tab = s.open[tabId]
  if (tab) tab.index = move.toIndex
}

export function noteDetached(s: State, windowId: number, index: number): void {
  shift(s, windowId, index, Infinity)
}

export function noteAttached(s: State, tabId: number, windowId: number, index: number): void {
  shift(s, windowId, Infinity, index)
  const tab = s.open[tabId]
  if (tab) {
    tab.windowId = windowId
    tab.index = index
  }
}

export function forgetTab(s: State, tabId: number): ClosedTab | undefined {
  s.recent = s.recent.filter(id => id !== tabId)
  const tab = s.open[tabId]
  if (!tab) return
  delete s.open[tabId]
  noteDetached(s, tab.windowId, tab.index)
  return tab
}

export function noteClosed(s: State, tabId: number): void {
  const tab = forgetTab(s, tabId)
  if (!tab?.url) return
  s.closed.push({ ...tab, id: tabId })
  if (s.closed.length > CLOSED_LIMIT) s.closed.shift()
}

export function closedTabs(s: State, incognito: boolean): Array<{ id: number; url: string }> {
  return s.closed
    .filter(t => t.incognito === incognito)
    .reverse()
    .map(({ id, url }) => ({ id, url }))
}

export function takeClosed(s: State, incognito: boolean, id?: number): ClosedTab | undefined {
  const i = s.closed.findLastIndex(t => t.incognito === incognito && (id === undefined || t.id === id))
  if (i === -1) return undefined
  const { id: _, ...tab } = s.closed.splice(i, 1)[0]!
  return tab
}

const KEY = 'tabLog'

let queue: Promise<unknown> = Promise.resolve()

// The worker dies when idle, hence storage; the queue serialises overlapping tab events.
export function updateTabLog<T>(fn: (s: State) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const got = await chrome.storage.session.get(KEY)
    const s = { ...emptyState(), ...(got[KEY] as State | undefined) }
    const out = await fn(s)
    await chrome.storage.session.set({ [KEY]: s })
    return out
  })
  queue = run.catch(() => {})
  return run
}

export async function focusWindow(from: Tab, windowId: number): Promise<void> {
  if (windowId !== from.windowId) await chrome.windows.update?.(windowId, { focused: true })
}

export async function reopenClosedTab(from: Tab, id?: number): Promise<boolean> {
  const created = await updateTabLog(async s => {
    const tab = takeClosed(s, from.incognito, id)
    if (!tab) return
    const { url, index, windowId } = tab
    const opened = await chrome.tabs.create({ url, index, windowId }).catch(error => {
      if (windowId === from.windowId) throw error
      return chrome.tabs.create({ url, windowId: from.windowId })
    })
    if (!opened) throw new Error('The browser did not create a tab')
    return opened
  })
  if (!created) return false
  // Once the tab exists, a failed focus request must not put it back in the closed list.
  await focusWindow(from, created.windowId)
  return true
}
