import { ACTIONS } from './actions.ts'
import { parseKeys, type KeyMatching } from './keys.ts'
import type { Binding } from './matcher.ts'
import { parse, type Stmt } from './dsl/parse.ts'
import { SCHEME_NAMES } from './theme.ts'

export interface Options {
  hintChars: string
  hintConfirm: boolean
  keyMatching: KeyMatching
  scrollStep: number
  scrollSmooth: boolean
  volumeStep: number
  searchEngine: string

  theme: string
  themeBg: string
  themeFg: string
  themeMuted: string
  themeBorder: string
  themeAccent: string
  themeAccentFg: string
  themeMatch: string
  themeMatchCurrent: string
  themeGround: string
  themeScrim: string
}

interface SiteResolution {
  disabled: boolean
  options: Options
  bindings: { normal: Binding[] }
}

type SiteStmt = Extract<Stmt, { kind: 'site' }>

const DEFAULT_OPTIONS: Options = {
  hintChars: 'fjdkslaghrueiwo',
  hintConfirm: false,
  keyMatching: 'physical',
  scrollStep: 60,
  scrollSmooth: true,
  volumeStep: 0.1,
  searchEngine: 'https://www.google.com/search?q=%s',

  theme: 'system',
  themeBg: '',
  themeFg: '',
  themeMuted: '',
  themeBorder: '',
  themeAccent: '',
  themeAccentFg: '',
  themeMatch: '',
  themeMatchCurrent: '',
  themeGround: '',
  themeScrim: '',
}

export const DEFAULT_DSL: string = ACTIONS.flatMap(a =>
  a.defaultKeys.map(k => `map ${k} ${a.id}`),
).join('\n')

function specificity(pattern: string): number {
  return pattern.split('.').filter(p => p !== '*').length
}

function matches(pattern: string, host: string): boolean {
  if (pattern.startsWith('*.')) return host.endsWith(pattern.slice(1))
  return pattern === host
}

interface OptionDef {
  key: keyof Options
  type: 'text' | 'number' | 'boolean' | 'choice' | 'color'
  choices?: string[]
}

export const OPTION_SCHEMA: readonly OptionDef[] = [
  { key: 'hintChars', type: 'text' },
  { key: 'hintConfirm', type: 'boolean' },
  { key: 'keyMatching', type: 'choice', choices: ['physical', 'logical'] },
  { key: 'scrollStep', type: 'number' },
  { key: 'scrollSmooth', type: 'boolean' },
  { key: 'volumeStep', type: 'number' },
  { key: 'searchEngine', type: 'text' },

  { key: 'theme', type: 'choice', choices: SCHEME_NAMES },
  { key: 'themeAccent', type: 'color' },
  { key: 'themeAccentFg', type: 'color' },
  { key: 'themeBg', type: 'color' },
  { key: 'themeFg', type: 'color' },
  { key: 'themeMuted', type: 'color' },
  { key: 'themeBorder', type: 'color' },
  { key: 'themeMatch', type: 'color' },
  { key: 'themeMatchCurrent', type: 'color' },
  { key: 'themeGround', type: 'color' },
  { key: 'themeScrim', type: 'color' },
]

const BY_KEY = new Map(OPTION_SCHEMA.map(d => [d.key as string, d]))

function applyOption(o: Options, option: string, value: string): void {
  const def = BY_KEY.get(option)
  if (!def) return

  if (def.type === 'number') {
    const n = Number(value)
    if (Number.isFinite(n)) (o[def.key] as number) = n
    return
  }
  if (def.type === 'boolean') {
    ;(o[def.key] as boolean) = value !== 'false'
    return
  }
  if (def.type === 'choice') {
    if (def.choices?.includes(value)) (o[def.key] as string) = value
    return
  }
  ;(o[def.key] as string) = value
}

function apply(stmts: Stmt[], out: SiteResolution, bindings: Map<string, string>): void {
  for (const s of stmts) {
    if (s.kind === 'map') bindings.set(s.keys, s.action)
    else if (s.kind === 'unmap') bindings.delete(s.keys)
    else if (s.kind === 'set') applyOption(out.options, s.option, s.value)
    else if (s.kind === 'disable') out.disabled = true
  }
}

function siteStmts(src: string): SiteStmt[] {
  return parse(src).stmts.filter((s): s is SiteStmt => s.kind === 'site')
}

export function resolveForHost(src: string, host: string): SiteResolution {
  const { stmts } = parse(src)

  const out: SiteResolution = {
    disabled: false,
    options: { ...DEFAULT_OPTIONS },
    bindings: { normal: [] },
  }
  const bindings = new Map<string, string>()

  apply(
    stmts.filter(s => s.kind !== 'site'),
    out,
    bindings,
  )

  const hits = stmts
    .filter((s): s is SiteStmt => s.kind === 'site' && matches(s.pattern, host))
    .map((s, i) => ({ s, i, spec: specificity(s.pattern) }))
    .sort((a, b) => a.spec - b.spec || a.i - b.i)

  for (const { s } of hits) apply(s.body, out, bindings)

  for (const [notation, action] of bindings) {
    const keys = parseKeys(notation)
    if (keys) out.bindings.normal.push({ keys, action, notation })
  }

  return out
}

export function disabledHosts(src: string): string[] {
  return siteStmts(src)
    .filter(s => s.body.some(b => b.kind === 'disable'))
    .map(s => s.pattern)
}
