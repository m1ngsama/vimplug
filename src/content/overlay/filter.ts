import { rankPages } from '../../shared/search.ts'

export interface Row {
  label: string
  sub?: string
  value: string
}

export function rankTabRows(rows: Row[], query: string): Row[] {
  if (!query.trim()) return rows
  return rankPages(rows, query, r => ({ title: r.label, url: r.sub ?? '' }))
}

export function filterRows<T extends Row>(rows: T[], query: string): T[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return rows
  return rows.filter(r => {
    const hay = `${r.label} ${r.sub ?? ''}`.toLowerCase()
    return terms.every(t => hay.includes(t))
  })
}
