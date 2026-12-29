import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findHistory, loadFindHistory, pushHistory, rememberFind } from './history.ts'

test('the newest query goes first and is not repeated', () => {
  assert.deepEqual(pushHistory(['b', 'a'], 'c'), ['c', 'b', 'a'])
  assert.deepEqual(pushHistory(['b', 'a'], 'a'), ['a', 'b'])
})

test('an empty query is not remembered and old queries fall off the end', () => {
  assert.deepEqual(pushHistory(['a'], ''), ['a'])
  assert.deepEqual(pushHistory(['c', 'b', 'a'], 'd', 3), ['d', 'c', 'b'])
})

test('private find history ignores regular queries on startup and after storage changes', async t => {
  let stored = { findHistory: ['regular'] }
  type Listener = Parameters<typeof chrome.storage.onChanged.addListener>[0]
  let changed: Listener = () => {}
  const storage = {
    onChanged: { addListener(cb: Listener) { changed = cb } },
    local: {
      get: async () => stored,
      set: async (items: typeof stored) => { stored = items },
    },
  }
  Object.assign(globalThis, { chrome: { storage } })
  t.after(() => { Reflect.deleteProperty(globalThis, 'chrome') })

  await loadFindHistory(true)
  const initial = findHistory()
  rememberFind('private')
  changed({ findHistory: { newValue: ['another regular query'] } }, 'local')

  assert.deepEqual(initial, [])
  assert.deepEqual(findHistory(), ['private'])
  assert.deepEqual(stored.findHistory, ['regular'])
})

test('the browser private flag keeps find working without access to storage', async t => {
  Object.assign(globalThis, { chrome: { extension: { inIncognitoContext: true } } })
  t.after(() => { Reflect.deleteProperty(globalThis, 'chrome') })

  await loadFindHistory()
  rememberFind('local')
  assert.equal(findHistory()[0], 'local')
})
