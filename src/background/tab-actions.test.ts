import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { emptyState, noteOpen } from './tab-log.ts'
import { runTabAction } from './tabs.ts'

type Tab = chrome.tabs.Tab

const current = { id: 1, windowId: 10, index: 1, incognito: false, active: true }
const other = { ...current, id: 2, windowId: 20, index: 0 }
const privateTab = { ...current, id: 3, windowId: 30, incognito: true }
const event = { addListener() {} }
let receive: Parameters<typeof chrome.runtime.onMessage.addListener>[0]

Object.assign(globalThis, {
  __TARGET__: 'safari',
  chrome: {
    runtime: {
      onMessage: { addListener(cb: typeof receive) { receive = cb } },
      onInstalled: event, onStartup: event,
    },
    action: { onClicked: event },
    storage: { onChanged: event },
    tabs: {
      onActivated: event, onCreated: event, onMoved: event, onUpdated: event, onRemoved: event,
      onAttached: event, onDetached: event,
    },
    windows: {},
  },
})
await import('./index.ts')
after(() => {
  Reflect.deleteProperty(globalThis, 'chrome')
  Reflect.deleteProperty(globalThis, '__TARGET__')
})

function browser(tabs: Tab[]) {
  const activated: number[] = []
  const focused: number[] = []
  const closed: number[] = []
  const log = emptyState()
  for (const tab of tabs) noteOpen(log, tab)
  let stored = { tabLog: log }
  const get = async (id: number) => {
    const tab = tabs.find(t => t.id === id)
    if (!tab) throw new Error('Tab does not exist')
    return tab
  }
  Object.assign(chrome.tabs, {
    query: async ({ windowId }: { windowId?: number }) =>
      tabs.filter(tab => windowId === undefined || tab.windowId === windowId),
    get,
    update: async (id: number, props: { active: boolean }) => {
      const tab = await get(id)
      if (props.active) activated.push(id)
      return { ...tab, ...props }
    },
    remove: async (ids: number | number[]) => { closed.push(...[ids].flat()) },
  })
  Object.assign(chrome.windows, {
    update: async (id: number, props: { focused: boolean }) => {
      if (props.focused) focused.push(id)
    },
  })
  Object.assign(chrome.storage, {
    session: {
      get: async () => structuredClone(stored),
      set: async (data: typeof stored) => { stored = structuredClone(data) },
    },
  })
  return { activated, focused, closed, log, state: () => stored.tabLog }
}

function request(message: object, tab: Tab = current): Promise<unknown> {
  return new Promise(resolve => { receive(message, { tab }, resolve) })
}

test('selecting a tab in a different window brings its window forward', async () => {
  const b = browser([current, other])
  assert.deepEqual(await request({ type: 'activateTab', id: other.id }), { ok: true })
  assert.deepEqual(b.activated, [other.id])
  assert.deepEqual(b.focused, [other.windowId])
})

test('a tab selection cannot cross from a normal window into private browsing', async () => {
  const b = browser([current, privateTab])
  assert.deepEqual(await request({ type: 'activateTab', id: privateTab.id }), { ok: false })
  assert.deepEqual(b.activated, [])
  assert.deepEqual(b.focused, [])
})

test('a closed selection fails without switching to another tab', async () => {
  const b = browser([current])
  assert.deepEqual(await request({ type: 'activateTab', id: other.id }), { ok: false })
  assert.deepEqual(b.activated, [])
  assert.deepEqual(b.focused, [])
})

test('the previous tab skips private and missing entries and focuses the matching window', async () => {
  const b = browser([current, other, privateTab])
  b.log.recent = [current.id, privateTab.id, 17, other.id]
  await runTabAction('lastTab', current)
  assert.deepEqual(b.activated, [other.id])
  assert.deepEqual(b.focused, [other.windowId])
})

test('switching between windows with already active tabs makes the jump reversible', async () => {
  const b = browser([current, other])
  await request({ type: 'activateTab', id: other.id })
  await runTabAction('lastTab', other)
  assert.deepEqual(b.activated, [other.id, current.id])
  assert.deepEqual(b.focused, [other.windowId, current.windowId])
})

test('a bulk close uses the current tab ID after its position changes', async () => {
  const b = browser([{ ...current, index: 0 }, { ...current, id: 6, index: 1, active: false }])
  await runTabAction('closeOtherTabs', current)
  assert.deepEqual(b.closed, [6])
})

test('a bulk close stops if the initiating tab has left the window', async () => {
  const b = browser([{ ...current, id: 5, index: 0 }])
  await runTabAction('closeTabsLeft', current)
  assert.deepEqual(b.closed, [])
})

test('an empty restore does not report success', async () => {
  browser([current])
  assert.deepEqual(await request({ type: 'runAction', id: 'restoreTab' }), { ok: false })
})

test('a failed new tab request reaches the sender', async () => {
  browser([current])
  chrome.tabs.create = async () => { throw new Error('Window closed') }
  assert.deepEqual(await request({ type: 'openUrl', url: 'https://example.org/', active: false }), { ok: false })
})

test('moving a private tab to its own window keeps it private and out of the closed list', async () => {
  const from = { ...privateTab, url: 'https://private.example/' }
  const b = browser([from])
  const created: unknown[] = []
  chrome.windows.create = async props => {
    created.push(props)
    return { id: 42, incognito: true }
  }
  await runTabAction('moveTabToWindow', from)
  assert.deepEqual(created, [{ url: from.url, incognito: true }])
  assert.deepEqual(b.closed, [from.id])
  assert.equal(b.state().open[from.id], undefined)
  assert.deepEqual(b.state().closed, [])
})

test('an unavailable replacement window leaves the original tab open', async () => {
  const from = { ...current, url: 'https://keep.example/' }
  const b = browser([from])
  chrome.windows.create = async () => undefined
  assert.equal(await runTabAction('moveTabToWindow', from), false)
  assert.deepEqual(b.closed, [])
})

test('a rejected window request reports failure without closing the source', async () => {
  const from = { ...current, url: 'https://keep.example/' }
  const b = browser([from])
  chrome.windows.create = async () => { throw new Error('Window unavailable') }
  assert.deepEqual(await request({ type: 'runAction', id: 'moveTabToWindow' }, from), { ok: false })
  assert.deepEqual(b.closed, [])
})

async function interruptMove(change: (tabs: Tab[]) => void) {
  const from = { ...current, url: 'https://first.example/' }
  const tabs = [{ ...from }]
  const b = browser(tabs)
  chrome.windows.create = async () => {
    change(tabs)
    return { id: 42, incognito: false }
  }
  const result = await request({ type: 'runAction', id: 'moveTabToWindow' }, from)
  return { result, closed: b.closed }
}

test('a page loaded while the new window opens stays in its tab', async () => {
  const move = await interruptMove(tabs => { tabs[0]!.url = 'https://second.example/' })
  assert.deepEqual(move, { result: { ok: false }, closed: [] })
})

test('moving the source to another window cancels the pending close', async () => {
  const move = await interruptMove(tabs => { tabs[0]!.windowId = other.windowId })
  assert.deepEqual(move, { result: { ok: false }, closed: [] })
})

test('reordering the source while the new window opens cancels the pending close', async () => {
  const move = await interruptMove(tabs => { tabs[0]!.index = 0 })
  assert.deepEqual(move, { result: { ok: false }, closed: [] })
})

test('a source closed while the new window opens is not closed again', async () => {
  const move = await interruptMove(tabs => { tabs.pop() })
  assert.deepEqual(move, { result: { ok: false }, closed: [] })
})

test('a move that closes the source does not replace the last real closure', async () => {
  const from = { ...current, url: 'https://moved.example/' }
  const b = browser([from])
  const last = { ...other, url: 'https://before.example/' }
  b.log.closed.push(last)
  chrome.windows.create = async () => ({ id: 42, incognito: false })
  assert.equal(await runTabAction('moveTabToWindow', from), true)
  assert.deepEqual(b.state().closed, [last])
  assert.equal(b.state().open[from.id], undefined)
})

test('the original record survives when a window returns no reopened tab', async () => {
  const b = browser([current])
  const last = { ...other, url: 'https://lost.example/' }
  b.log.closed.push(last)
  Object.assign(chrome.tabs, { create: async () => undefined })
  assert.deepEqual(await request({ type: 'runAction', id: 'restoreTab' }), { ok: false })
  assert.deepEqual(b.state().closed, [last])
})

test('a restore brings the original window forward after creating the tab', async () => {
  const b = browser([current])
  const last = { ...other, url: 'https://restored.example/' }
  b.log.closed.push(last)
  chrome.tabs.create = async () => ({ ...last, id: 44 })
  assert.deepEqual(await request({ type: 'runAction', id: 'restoreTab' }), { ok: true })
  assert.deepEqual(b.focused, [other.windowId])
  assert.deepEqual(b.state().closed, [])
})

test('jumping to a mark ignores a private tab with the same URL', async () => {
  const url = 'https://docs.example/chapter'
  const b = browser([current, { ...privateTab, url }, { ...other, url }])
  chrome.tabs.sendMessage = async () => undefined
  const result = await request({ type: 'gotoMark', url, x: 0, y: 100 })
  assert.deepEqual(result, { ok: true })
  assert.deepEqual(b.activated, [other.id])
  assert.deepEqual(b.focused, [other.windowId])
})

test('only the reopened mark tab receives its pending scroll position', async () => {
  const url = 'https://docs.example/reopened'
  browser([privateTab, current])
  const created = { ...privateTab, id: 42, url }
  const requests: unknown[] = []
  chrome.tabs.create = async props => {
    requests.push(props)
    return created
  }
  Object.assign(chrome.storage, { local: { get: async () => ({}), set: async () => {} } })
  const startup = (tab: Tab) => new Promise<{ scroll?: unknown }>(resolve => {
    receive({ type: 'getDsl' }, { tab, url, frameId: 0 }, data => resolve(data as { scroll?: unknown }))
  })
  await request({ type: 'gotoMark', url, x: 0, y: 73 }, privateTab)
  assert.deepEqual(requests, [{ url, windowId: privateTab.windowId }])
  assert.equal((await startup(current)).scroll, undefined)
  assert.equal((await startup(privateTab)).scroll, undefined)
  assert.deepEqual((await startup(created)).scroll, { x: 0, y: 73 })
  assert.equal((await startup(created)).scroll, undefined)
})

test('private marks stay in session storage and reject reads from normal tabs', async () => {
  browser([privateTab, current])
  const session: Record<string, unknown> = {}
  const area: chrome.storage.StorageArea = {
    get: async key => ({ [String(key)]: session[String(key)] }),
    set: async data => { Object.assign(session, data) },
  }
  Object.assign(chrome.storage, { session: area })
  const key = 'mark:global:A'
  const position = { url: 'https://private.example/', x: 0, y: 42 }
  const send = (type: string, tab: Tab) => new Promise(resolve => {
    if (!receive({ type, key, position }, { tab }, resolve)) resolve(undefined)
  })
  assert.deepEqual(await send('savePrivateMark', privateTab), { ok: true })
  assert.deepEqual(session[key], position)
  assert.equal(await send('getPrivateMark', current), undefined)
  assert.deepEqual(await send('getPrivateMark', privateTab), { position })
})

test('startup without an identified tab cannot opt into persistent history', async () => {
  Object.assign(chrome.storage, { local: { get: async () => ({}) } })
  const startup = new Promise<{ incognito?: boolean }>(resolve => {
    receive({ type: 'getDsl' }, {}, result => resolve(result as { incognito?: boolean }))
  })
  assert.equal((await startup).incognito, true)
})

test('a configuration read failure still answers without enabling persistent history', async () => {
  Object.assign(chrome.storage, {
    local: { get: async () => { throw new Error('Storage unavailable') } },
  })
  assert.equal(await request({ type: 'getDsl' }, privateTab), null)
})
