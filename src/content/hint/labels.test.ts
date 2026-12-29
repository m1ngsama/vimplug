import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spread, generateLabels } from './labels.ts'
import { resolveForHost } from '../../shared/config.ts'

const noPrefixCollision = (labels: string[]) => {
  for (const a of labels) {
    for (const b of labels) {
      if (a !== b && b.startsWith(a)) return `${a} is a prefix of ${b}`
    }
  }
  return null
}

test('labels stay one character while the alphabet can cover every target', () => {
  assert.deepEqual(generateLabels(3, 'abc'), ['a', 'b', 'c'])
  assert.ok(generateLabels(9, 'abcdefghi').every(l => l.length === 1))
})

test('the earliest targets keep the shortest labels', () => {
  const labels = generateLabels(20, 'abcde')
  assert.equal(labels[0]?.length, 1)
  assert.ok(labels.at(-1)!.length > 1)
})

test('no label is a prefix of another', () => {
  for (const n of [1, 2, 5, 9, 12, 27, 64, 200]) {
    const labels = generateLabels(n, 'fjdkslagh')
    assert.equal(noPrefixCollision(labels), null, `n=${n}: ${noPrefixCollision(labels)}`)
  }
})

test('labels are unique', () => {
  const labels = generateLabels(200, 'fjdkslagh')
  assert.equal(new Set(labels).size, 200)
})

test('it produces exactly as many labels as asked for', () => {
  for (const n of [0, 1, 7, 40, 300]) assert.equal(generateLabels(n, 'fjdkslagh').length, n)
})

test('a realistic page keeps most labels to two characters', () => {
  const labels = generateLabels(60, 'fjdkslagh')
  assert.ok(labels.every(l => l.length <= 2), 'some label needed three characters')
  assert.ok(labels.filter(l => l.length === 1).length > 0, 'no single-character labels at all')
})

test('the default alphabet keeps a page of 200 hints to two keys', () => {
  const { hintChars } = resolveForHost('', 'example.com').options
  assert.ok(generateLabels(200, hintChars).every(l => l.length <= 2))
})

test('only alphabet characters appear', () => {
  for (const l of generateLabels(30, 'xy')) assert.match(l, /^[xy]+$/)
})

test('zero targets yields no labels', () => {
  assert.deepEqual(generateLabels(0, 'abc'), [])
})

test('an empty alphabet yields no labels rather than looping', () => {
  assert.deepEqual(generateLabels(5, ''), [])
})

test('a single-character alphabet yields no labels', () => {
  assert.deepEqual(generateLabels(3, 'a'), [])
})

test('a label that would cover another moves to its right', () => {
  const box = (x: number, y: number) => ({ x, y, w: 20, h: 18 })
  assert.deepEqual(spread([box(0, 0), box(5, 4), box(100, 0)]), [
    { x: 0, y: 0 },
    { x: 21, y: 4 },
    { x: 100, y: 0 },
  ])
})

test('a label pushed onto a third keeps moving until it is clear', () => {
  const box = (x: number, y: number) => ({ x, y, w: 20, h: 18 })
  assert.deepEqual(spread([box(0, 0), box(22, 0), box(5, 0)]), [
    { x: 0, y: 0 },
    { x: 22, y: 0 },
    { x: 43, y: 0 },
  ])
})

test('labels in the bottom right stay in the viewport without covering each other', () => {
  const boxes = [789, 778, 767].map(x => ({ x, y: 588, w: 15, h: 19 }))
  const places = spread(boxes, 800, 600)
  assert.ok(places.every(p => p.x >= 0 && p.x + 15 <= 800 && p.y >= 0 && p.y + 19 <= 600))
  assert.ok(places.every((a, i) => places.slice(i + 1).every(b =>
    Math.abs(a.x - b.x) >= 15 || Math.abs(a.y - b.y) >= 19,
  )))
})

test('case variants in a custom alphabet cannot produce duplicate hints', () => {
  assert.deepEqual(generateLabels(3, 'fFjj'), ['f', 'jf', 'jj'])
  assert.deepEqual(generateLabels(3, 'fF'), [])
})
