import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Suggestion } from './omnibar.ts'

test('the omnibar keeps regular and private suggestions separate', async t => {
  const regular = { id: 1, incognito: false, url: 'https://regular.example/' }
  const privateTab = { id: 2, incognito: true, url: 'https://private.example/' }
  const bookmark = { title: 'Saved', url: 'https://saved.example/' }
  const history = { url: 'https://visited.example/' }
  const event = { addListener() {} }
  type Listener = Parameters<typeof chrome.runtime.onMessage.addListener>[0]
  let receive: Listener
  Object.assign(globalThis, {
    chrome: {
      runtime: {
        onMessage: { addListener(cb: Listener) { receive = cb } },
        onInstalled: event,
        onStartup: event,
      },
      action: { onClicked: event },
      sessions: {},
      storage: { onChanged: event },
      tabs: {
        onActivated: event,
        onUpdated: event,
        onRemoved: event,
        query: async () => [regular, privateTab],
      },
      bookmarks: { search: async () => [bookmark] },
      history: { search: async () => [history] },
    },
  })
  t.after(() => { Reflect.deleteProperty(globalThis, 'chrome') })
  await import('./index.ts')
  const suggest = (from: typeof regular, only?: 'bookmark') => {
    const tab = { ...from, active: true, index: 0, windowId: from.id }
    return new Promise<string[]>(resolve => {
      receive({ type: 'suggest', query: '', only }, { tab }, result => {
        resolve((result as { rows: Suggestion[] }).rows.map(row => row.url))
      })
    })
  }

  assert.deepEqual(await suggest(regular, 'bookmark'), [bookmark.url])
  assert.deepEqual(await suggest(regular), [regular.url, bookmark.url, history.url])
  assert.deepEqual(await suggest(privateTab), [privateTab.url, bookmark.url])
})
