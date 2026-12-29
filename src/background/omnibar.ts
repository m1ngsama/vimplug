import { rankPages } from '../shared/search.ts'

export type SuggestionKind = 'tab' | 'bookmark' | 'history'

export interface Suggestion {
  kind: SuggestionKind
  title: string
  url: string
  tabId?: number
  visits?: number
}

const KIND_WEIGHT: Record<SuggestionKind, number> = { tab: 100, bookmark: 50, history: 0 }

export function rankSuggestions(items: Suggestion[], query: string): Suggestion[] {
  const ranked = rankPages(items, query, item => ({
    title: item.title,
    url: item.url,
    weight: KIND_WEIGHT[item.kind] + Math.min(10, (item.visits ?? 0) / 10),
  }))
  const seen = new Set<string>()
  return ranked.filter(item => {
    if (!item.url || seen.has(item.url)) return false
    seen.add(item.url)
    return true
  })
}
