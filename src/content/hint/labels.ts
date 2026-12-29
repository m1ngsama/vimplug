export function generateLabels(count: number, chars: string): string[] {
  const alphabet = [...new Set(chars.toLowerCase())]
  if (count <= 0 || alphabet.length < 2) return []

  const labels = [...alphabet]
  while (labels.length < count) {
    const shortest = Math.min(...labels.map(l => l.length))
    let idx = labels.length - 1
    while (labels[idx]!.length !== shortest) idx -= 1

    const parent = labels.splice(idx, 1)[0]!
    for (const c of alphabet) labels.push(parent + c)
  }
  return labels.slice(0, count)
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export function spread(
  boxes: Box[],
  width = Infinity,
  height = Infinity,
): Array<{ x: number; y: number }> {
  const placed: Box[] = []
  for (const box of boxes) {
    const x = Math.max(0, Math.min(box.x, width - box.w))
    const y = Math.max(0, Math.min(box.y, height - box.h))
    const at = { ...box, x, y }
    let left = false
    for (let hit = placed.find(p => overlaps(p, at)); hit; hit = placed.find(p => overlaps(p, at))) {
      if (left) {
        at.x = hit.x - at.w - 1
        if (at.x >= 0) continue
        at.y += y > height / 2 ? -at.h - 1 : at.h + 1
        if (at.y < 0 || at.y + at.h > height) {
          at.y = y
          at.x = x
          break
        }
      } else {
        at.x = hit.x + hit.w + 1
        if (at.x + at.w <= width) continue
      }
      at.x = x
      left = !left
    }
    placed.push(at)
  }
  return placed.map(({ x, y }) => ({ x, y }))
}
