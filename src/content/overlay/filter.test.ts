import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterRows, rankTabRows } from './filter.ts'

const rows = [
  { label: 'GitHub', sub: 'https://github.com', value: '1' },
  { label: 'Hacker News', sub: 'https://news.ycombinator.com', value: '2' },
  { label: 'docs', sub: 'https://example.com/GITHUB', value: '3' },
]

test('an empty query keeps everything', () => {
  assert.equal(filterRows(rows, '').length, 3)
  assert.equal(filterRows(rows, '   ').length, 3)
})

test('matching is case insensitive on the label', () => {
  assert.deepEqual(
    filterRows(rows, 'github').map(r => r.value),
    ['1', '3'],
  )
})

test('the sub line participates in matching', () => {
  assert.deepEqual(
    filterRows(rows, 'ycombinator').map(r => r.value),
    ['2'],
  )
})

test('all terms must match, in any order', () => {
  assert.deepEqual(
    filterRows(rows, 'news hacker').map(r => r.value),
    ['2'],
  )
})

test('no match yields an empty list', () => {
  assert.deepEqual(filterRows(rows, 'nothing here'), [])
})

test('tab search keeps recent tabs first on a tie, including duplicate URLs', () => {
  const tabs = [
    { label: 'Docs', sub: 'https://docs.test/', value: '7' },
    { label: 'Docs', sub: 'https://docs.test/', value: '3' },
  ]
  assert.deepEqual(rankTabRows(tabs, '  '), tabs)
  assert.deepEqual(rankTabRows(tabs, 'docs'), tabs)
})

test('tab search prefers title prefixes, then words, then substrings and URLs', () => {
  const tabs = [
    { label: 'Read me', sub: 'https://docs.test/', value: '1' },
    { label: 'Team redocs', value: '2' },
    { label: 'Team Docs', value: '3' },
    { label: 'Docs for everyone', value: '4' },
  ]
  assert.deepEqual(rankTabRows(tabs, 'docs').map(t => t.value), ['4', '3', '2', '1'])
})

test('a short abbreviation finds a title without outranking a literal match', () => {
  const tabs = [
    { label: 'GitHub Pull Requests', value: '1' },
    { label: 'Issue GHPR', value: '2' },
  ]
  assert.deepEqual(rankTabRows(tabs, 'ghpr').map(t => t.value), ['2', '1'])
})

test('a pair of scattered letters does not count as a match', () => {
  assert.deepEqual(rankTabRows(rows, 'gb'), [])
})

test('a full phrase outranks the same words separated or reversed', () => {
  const tabs = [
    { label: 'Pull from GitHub', value: '1' },
    { label: 'GitHub and pull requests', value: '2' },
    { label: 'GitHub Pull Requests', value: '3' },
  ]
  assert.equal(rankTabRows(tabs, 'github pull')[0]?.value, '3')
})

test('tab search combines Chinese text with a URL term in either order', () => {
  const tabs = [
    { label: '使用文档', sub: 'https://vimplug.test/', value: '1' },
    { label: '开发进度', sub: 'https://vimplug.test/', value: '2' },
  ]
  assert.deepEqual(rankTabRows(tabs, 'Vimplug 文档'), [tabs[0]])
})
