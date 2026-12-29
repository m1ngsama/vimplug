import { focusWindow, forgetTab, noteActive, previousTab, reopenClosedTab, updateTabLog } from './tab-log.ts'

type Tab = chrome.tabs.Tab

export async function visibleTabs(from: Tab): Promise<Tab[]> {
  const tabs = await chrome.tabs.query({})
  return tabs.filter(t => t.incognito === from.incognito)
}

export async function activateTab(from: Tab, target: Tab): Promise<boolean> {
  const id = target.id
  if (id === undefined || from.incognito !== target.incognito) return false
  const updated = await chrome.tabs.update(id, { active: true })
  const windowId = updated?.windowId ?? target.windowId
  if (windowId !== from.windowId) {
    await focusWindow(from, windowId)
    // Switching windows can leave both tabs active, with no tabs.onActivated event.
    await updateTabLog(s => {
      if (from.id !== undefined) noteActive(s, from.id)
      noteActive(s, id)
    })
  }
  return true
}

export function resolveTabTarget(index: number, total: number, dir: 1 | -1, repeat = 1): number {
  if (total <= 0) return 0
  return (((index + dir * repeat) % total) + total) % total
}

async function step(windowId: number, dir: 1 | -1, repeat: number): Promise<void> {
  const tabs = await chrome.tabs.query({ windowId })
  const current = tabs.findIndex(t => t.active)
  if (current === -1) return
  const target = tabs[resolveTabTarget(current, tabs.length, dir, repeat)]
  if (target?.id !== undefined) await chrome.tabs.update(target.id, { active: true })
}

export function nextZoom(action: string, current: number, count: number): number {
  if (action === 'zoomReset') return 0
  const next = current + (action === 'zoomIn' ? 0.1 : -0.1) * count
  return Math.min(5, Math.max(0.25, Math.round(next * 100) / 100))
}

async function moveBy(tab: chrome.tabs.Tab, offset: number): Promise<boolean> {
  if (tab.id === undefined || !chrome.tabs.move) return false
  const tabs = await chrome.tabs.query({ windowId: tab.windowId })
  const index = resolveTabTarget(tab.index, tabs.length, offset > 0 ? 1 : -1, Math.abs(offset))
  await chrome.tabs.move(tab.id, { index })
  return true
}

async function jumpToEdge(tab: chrome.tabs.Tab, edge: 'first' | 'last'): Promise<void> {
  const tabs = await chrome.tabs.query({ windowId: tab.windowId })
  const target = edge === 'first' ? tabs[0] : tabs.at(-1)
  if (target?.id !== undefined) await chrome.tabs.update(target.id, { active: true })
}

const CLOSES: Record<string, (index: number, current: number) => boolean> = {
  closeOtherTabs: (i, current) => i !== current,
  closeTabsLeft: (i, current) => i < current,
  closeTabsRight: (i, current) => i > current,
}

export function tabsToClose(action: string, tabs: chrome.tabs.Tab[], current: number): number[] {
  const closes = CLOSES[action]
  if (!closes) return []
  return tabs.filter(t => !t.pinned && closes(t.index, current)).flatMap(t => t.id ?? [])
}

export async function runTabAction(id: string, tab: chrome.tabs.Tab, count = 1): Promise<boolean> {
  const tabId = tab.id
  switch (id) {
    case 'lastTab': {
      if (tabId === undefined) return false
      const tabs = await visibleTabs(tab)
      const available = new Set(tabs.flatMap(t => t.id ?? []))
      const last = await updateTabLog(s => previousTab(s, tabId, available))
      const target = last === undefined ? undefined : tabs.find(t => t.id === last)
      return target ? activateTab(tab, target) : true
    }
    case 'moveTabLeft':
      return moveBy(tab, -count)
    case 'moveTabRight':
      return moveBy(tab, count)
    case 'firstTab':
      await jumpToEdge(tab, 'first')
      return true
    case 'lastTabInWindow':
      await jumpToEdge(tab, 'last')
      return true
    case 'nextTab':
      await step(tab.windowId, 1, count)
      return true
    case 'prevTab':
      await step(tab.windowId, -1, count)
      return true
    case 'reload':
      if (tabId !== undefined) await chrome.tabs.reload(tabId)
      return true
    case 'reloadHard':
      if (tabId !== undefined) await chrome.tabs.reload(tabId, { bypassCache: true })
      return true
    case 'toggleMuteTab':
      if (tabId !== undefined) await chrome.tabs.update(tabId, { muted: !tab.mutedInfo?.muted })
      return true
    case 'togglePinTab': {
      if (tabId === undefined) return false
      const pinned = !tab.pinned
      const now = await chrome.tabs.update(tabId, { pinned })
      return now?.pinned === pinned
    }
    case 'zoomIn':
    case 'zoomOut':
    case 'zoomReset': {
      const tabs = chrome.tabs
      if (tabId === undefined || !tabs.getZoom || !tabs.setZoom) return false
      // WebKit applies Chrome's reset value of zero as a literal zoom factor.
      const zoom = nextZoom(id, await tabs.getZoom(tabId), count)
      await tabs.setZoom(tabId, __TARGET__ === 'safari' && zoom === 0 ? 1 : zoom)
      return true
    }
    case 'viewSource':
      if (__TARGET__ === 'safari' || !tab.url) return false
      await chrome.tabs.create({
        url: `view-source:${tab.url}`,
        index: tab.index + 1,
        windowId: tab.windowId,
      })
      return true
    case 'moveTabToWindow':
      if (tabId === undefined) return false
      // Safari builds reopen the URL to support hosts that cannot transfer an existing tab.
      if (__TARGET__ !== 'safari') await chrome.windows.create({ tabId })
      else if (tab.url) {
        const replacement = await chrome.windows.create({ url: tab.url, incognito: tab.incognito })
        if (!replacement) return false
        // Serialize with onRemoved so moving the page doesn't add a duplicate to X.
        return updateTabLog(async s => {
          const source = await chrome.tabs.get(tabId)
          if (source.url !== tab.url || source.windowId !== tab.windowId ||
              source.index !== tab.index || source.incognito !== tab.incognito) return false
          await chrome.tabs.remove(tabId)
          forgetTab(s, tabId)
          return true
        })
      } else return false
      return true
    case 'closeOtherTabs':
    case 'closeTabsLeft':
    case 'closeTabsRight': {
      const tabs = await chrome.tabs.query({ windowId: tab.windowId })
      const current = tabs.find(t => t.id === tabId)
      if (tabId === undefined || !current) return false
      const ids = tabsToClose(id, tabs, current.index)
      if (ids.length) await chrome.tabs.remove(ids)
      return true
    }
    case 'closeTab':
      if (tabId !== undefined) await chrome.tabs.remove(tabId)
      return true
    case 'restoreTab':
      if (!chrome.sessions) return reopenClosedTab(tab)
      await chrome.sessions.restore()
      return true
    case 'duplicateTab':
      if (tabId !== undefined) await chrome.tabs.duplicate(tabId)
      return true
    case 'newTab':
      await chrome.tabs.create({ windowId: tab.windowId })
      return true
    default:
      return false
  }
}
