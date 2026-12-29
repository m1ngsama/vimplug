function wordStart(text: string, at: number): boolean {
  return at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]!)
}

function abbreviation(title: string, term: string): boolean {
  if (!/^[\p{L}\p{N}]{3,}$/u.test(term)) return false
  let last = -Infinity
  let typed = 0
  for (let i = 0; i < title.length; i++) {
    if (title[i] !== term[typed]) continue
    if (i - last > 3 && !wordStart(title, i)) continue
    last = i
    if (++typed === term.length) return true
  }
  return false
}

interface Page {
  title: string
  url: string
  weight?: number
}

function relevance(page: Page, phrase: string, terms: string[]): number | null {
  if (!phrase) return 0
  const title = page.title.toLowerCase()
  if (title.startsWith(phrase)) return 20
  if (terms.length > 1 && title.includes(phrase)) return 16

  const url = page.url.toLowerCase()
  let score = 0
  for (const term of terms) {
    const at = title.indexOf(term)
    if (at >= 0) score += wordStart(title, at) ? 12 : 8
    else if (url.includes(term)) score += 4
    else if (abbreviation(title, term)) score += 1
    else return null
  }
  return score / terms.length
}

export function rankPages<T>(items: T[], query: string, page: (item: T) => Page): T[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const phrase = terms.join(' ')
  const hits: Array<{ item: T; score: number }> = []
  for (const item of items) {
    const candidate = page(item)
    const score = relevance(candidate, phrase, terms)
    if (score !== null) hits.push({ item, score: (candidate.weight ?? 0) + score })
  }
  return hits.sort((a, b) => b.score - a.score).map(hit => hit.item)
}
