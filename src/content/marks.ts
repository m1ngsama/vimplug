import { deepActiveElement } from './focus.ts'
import { resolveScrollBox } from './actions/scroll-target.ts'

interface MarkPosition {
  x: number
  y: number
}

export function markKey(host: string, path: string, ch: string): string {
  return `mark:${host}${path}:${ch}`
}

export function isMarkChar(ch: string): boolean {
  return /^[a-z]$/i.test(ch)
}

const scrolledBox = () => resolveScrollBox(deepActiveElement(document), 'y')

let previous: MarkPosition | null = null

export function rememberPosition(at?: MarkPosition): void {
  const box = scrolledBox()
  previous = at ?? { x: box.scrollX, y: box.scrollY }
}

function jumpBack(): boolean {
  const to = previous
  if (!to) return false
  rememberPosition()
  scrolledBox().to(to.x, to.y)
  return true
}

const isGlobal = (ch: string): boolean => /^[A-Z]$/.test(ch)
const keyFor = (ch: string) => isGlobal(ch)
  ? `mark:global:${ch}`
  : markKey(location.hostname, location.pathname, ch)

type Mark = MarkPosition & { url?: string }

export async function saveMark(ch: string, incognito: boolean): Promise<void> {
  const key = keyFor(ch)
  const box = isGlobal(ch) ? window : scrolledBox()
  const position: Mark = { x: box.scrollX, y: box.scrollY }
  if (isGlobal(ch)) position.url = location.href
  if (!incognito) return chrome.storage.local.set({ [key]: position })
  const result = await chrome.runtime.sendMessage({ type: 'savePrivateMark', key, position })
  if (!(result as { ok?: boolean } | null)?.ok) throw new Error('Could not save the private mark')
}

async function readMark(key: string, incognito: boolean): Promise<Mark | undefined> {
  if (!incognito) return (await chrome.storage.local.get(key))[key] as Mark | undefined
  const result = await chrome.runtime.sendMessage({ type: 'getPrivateMark', key }) as {
    position?: Mark
    ok?: boolean
  } | null
  if (!result || result.ok === false) throw new Error('Could not read the private mark')
  return result.position
}

export async function jumpMark(ch: string, incognito: boolean): Promise<boolean> {
  if (ch === '`') return jumpBack()
  const pos = await readMark(keyFor(ch), incognito)
  if (!pos) return false
  if (pos.url !== undefined && pos.url !== location.href) {
    const result = await chrome.runtime.sendMessage({ type: 'gotoMark', ...pos })
    if (!(result as { ok?: boolean } | null)?.ok) throw new Error('Could not open the marked page')
    return true
  }
  rememberPosition()
  if (pos.url === undefined) scrolledBox().to(pos.x, pos.y)
  else window.scrollTo(pos.x, pos.y)
  return true
}
