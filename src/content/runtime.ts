import { Matcher } from '../shared/matcher.ts'
import { resolveForHost, DEFAULT_DSL } from '../shared/config.ts'
import { ModeMachine, needsKeydown, type Mode } from './mode.ts'
import { fromEvent } from './event-keys.ts'
import { fromInputMethod, trackComposition } from './composition.ts'
import { boundKeyIds, shouldHandle } from './dispatch.ts'
import { deepActiveElement, modeForFocus, ownsEscape } from './focus.ts'
import { runAction, openTarget, type ActionContext } from './actions/index.ts'
import { clipboardTarget } from './actions/clipboard.ts'
import { Scroller } from './actions/scroll.ts'
import { isScrollArea } from './actions/scroll-target.ts'
import { collectTargets, reachable } from './hint/collect.ts'
import { keyId } from '../shared/keys.ts'
import { CountBuffer } from '../shared/count.ts'
import { startHint, type HintSession } from './hint/index.ts'
import { resolveTheme } from '../shared/theme.ts'
import { startOverlay } from './overlay/index.ts'
import { createFind } from './find/index.ts'
import { findHistory, loadFindHistory } from './find/history.ts'
import { isMarkChar, saveMark, jumpMark, rememberPosition } from './marks.ts'
import { beginVisual, moveVisual, yankVisual, clearVisual } from './visual.ts'
import { createIndicator } from './indicator.ts'
import { shieldOurFocus } from './focus-shield.ts'

interface Startup {
  dsl: string
  incognito: boolean
  scroll?: { x: number; y: number }
}

async function loadStartup(): Promise<Startup> {
  const res = (await chrome.runtime.sendMessage({ type: 'getDsl' }).catch(() => null)) as {
    dsl?: unknown
    incognito?: boolean
    scroll?: Startup['scroll']
  } | null
  return {
    dsl: typeof res?.dsl === 'string' ? res.dsl : DEFAULT_DSL,
    // A failed startup must not expose regular history or persist private data.
    incognito: res == null || res.incognito === true || chrome.extension?.inIncognitoContext === true,
    scroll: res?.scroll,
  }
}

declare global {
  interface Window {
    __vimplugLoaded?: true
  }
}

// Control counts too: Caps Lock is commonly remapped to it, which puts it under the Escape finger.
const cancels = (e: KeyboardEvent): boolean => e.key === 'Escape' || e.key === 'Control'

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])
const JUMPS = new Set([
  'scrollToTop',
  'scrollToBottom',
  'scrollToPercent',
  'findNext',
  'findPrev',
  'findSelection',
  'findSelectionBack',
])

async function main(): Promise<void> {
  const { dsl, scroll, incognito } = await loadStartup()
  if (scroll) {
    const land = () => window.scrollTo(scroll.x, scroll.y)
    if (document.readyState === 'complete') land()
    else window.addEventListener('load', land, { once: true })
  }
  const site = resolveForHost(dsl, location.hostname)
  if (site.disabled) return

  const { keyMatching } = site.options
  const matcher = new Matcher(site.bindings.normal, keyMatching)
  const boundIds = boundKeyIds(site.bindings.normal, keyMatching)
  const modes = new ModeMachine()
  const count = new CountBuffer()
  const theme = resolveTheme(
    site.options,
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  const indicator = createIndicator(theme)
  const cancelPrefix = () => {
    count.reset()
    if (!matcher.pending) return
    matcher.reset()
    indicator.prefix(matcher)
  }
  let pane: Element | null = null
  const scroller = new Scroller(
    () => site.options,
    () => pane?.isConnected ? pane : deepActiveElement(document),
    () => clicked,
  )
  let clicked: Element | null = null
  document.addEventListener(
    'mousedown',
    e => {
      cancelPrefix()
      pane = null
      const at = e.composedPath()[0]
      if (at instanceof Element) clicked = at
    },
    { capture: true, passive: true },
  )

  let hint: HintSession | null = null
  let heldFromHint = false

  // The overlay focuses its input synchronously.
  let overlayOpen = false
  const finder = createFind(theme)
  void loadFindHistory(incognito)
  let awaitingMark: 'set' | 'jump' | null = null
  let passNext = false

  let last: [id: string, times: number] | null = null
  const dispatch = (id: string, key: string | null, times = 1): boolean => {
    if (id === 'repeatLast')
      return last !== null && dispatch(last[0], null, times > 1 ? times : last[1])
    if (id === 'scrollToPercent' && times === 1) return false
    if (JUMPS.has(id)) rememberPosition()
    const ran = scroller.press(id, key, times) || runAction(id, ctx, times)
    if (ran) last = [id, times]
    return ran
  }

  const ctx: ActionContext = {
    opts: site.options,
    enter: (m: Mode) => modes.enter(m),
    startHint: ({ newTab = false, frames, scroll, copy = false, keep = false, hover = false }) => {
      scroller.stop()
      let targets: Element[] | undefined
      if (scroll) targets = collectTargets(document, isScrollArea)
      if (frames) targets = Array.from(document.querySelectorAll('iframe')).filter(reachable)
      const session = startHint({
        chars: site.options.hintChars,
        confirmText: site.options.hintConfirm,
        newTab,
        copy,
        keep,
        hover,
        theme,
        open: (url, newTab, background) => openTarget(url, newTab, background, indicator.flash),
        notify: indicator.flash,
        onEnd: () => {
          if (modes.current === 'hint') modes.enter('normal')
        },
        targets,
        choosePane: scroll ? el => {
          pane = el
          indicator.flash('Scroll area selected')
        } : undefined,
      })
      if (!session) return false
      hint = session
      modes.enter('hint')
      return true
    },
    startVisual: () => {
      if (!beginVisual()) return false
      modes.enter('visual')
      return true
    },
    awaitMark: kind => {
      awaitingMark = kind
      modes.enter('pending')
      return true
    },
    clearFind: () => {
      finder.clear()
      return true
    },
    find: dir => {
      if (dir === 'open') return ctx.startOverlay('find')
      if (!finder.active) {
        const last = findHistory()[0]
        const total = last ? finder.search(last) : 0
        if (total === 0) return false
        finder.select()
        indicator.flash(`1/${total}`)
        return true
      }
      const at = finder.step(dir)
      if (at) indicator.flash(`${at.index + 1}/${at.total}`)
      return true
    },
    findSelection: dir => {
      const sel = getSelection()
      const query = sel?.toString().trim()
      if (!sel || !query) return false
      return finder.search(query, sel.getRangeAt(0)) > 0 && ctx.find(dir)
    },
    passNextKey: () => {
      passNext = true
      indicator.flash('Next key goes to the page')
      return true
    },
    notify: indicator.flash,
    startOverlay: (kind, newTab) => {
      if (overlayOpen) return false
      overlayOpen = true
      const origin = kind === 'find' ? { x: window.scrollX, y: window.scrollY } : null
      if (origin) requestAnimationFrame(() => setTimeout(() => finder.prepare()))
      modes.enter('command')
      startOverlay(
        kind,
        site.bindings.normal,
        site.options.searchEngine,
        reason => {
          overlayOpen = false
          if (origin && reason === 'cancel') {
            finder.clear()
            window.scrollTo(origin.x, origin.y)
          }
          if (origin && reason === 'submit') {
            rememberPosition(origin)
            finder.select()
          }
          syncMode()
        },
        id => dispatch(id, null),
        theme,
        query => {
          const found = finder.search(query)
          if (found === 0 && origin) window.scrollTo(origin.x, origin.y)
          return found
        },
        indicator.flash,
        newTab,
      )
      return true
    },
  }

  const cancelInput = () => {
    cancelPrefix()
    passNext = false
    if (hint || awaitingMark) modes.enter('normal')
  }
  const onComposition = () => {
    if (hint) indicator.flash('Hints need the input method off')
    cancelInput()
  }
  trackComposition(onComposition)

  const onKeydown = (e: KeyboardEvent) => {
    if (fromInputMethod(e)) return onComposition()
    if (passNext) {
      if (!MODIFIER_KEYS.has(e.key)) passNext = false
      return
    }
    if (modes.current !== 'normal' && (e.metaKey || e.altKey || e.ctrlKey) && !cancels(e)) return
    if (e.repeat && heldFromHint) {
      e.preventDefault()
      return
    }

    if (awaitingMark) {
      if (MODIFIER_KEYS.has(e.key)) return
      e.preventDefault()
      const kind = awaitingMark
      awaitingMark = null
      const ch = e.shiftKey && e.key.length === 1 ? e.key.toUpperCase() : e.key
      if (isMarkChar(ch) || (kind === 'jump' && ch === '`')) {
        const action = kind === 'set' ? saveMark(ch, incognito) : jumpMark(ch, incognito)
        void action.catch(() => {
          indicator.flash(kind === 'set' ? 'Could not save this mark' : 'Could not jump to this mark')
        })
      }
      modes.enter('normal')
      return
    }

    if (modes.current === 'visual') {
      if (cancels(e)) {
        e.preventDefault()
        clearVisual()
        modes.enter('normal')
      } else if (e.key === 'y') {
        e.preventDefault()
        yankVisual().then(
          n => {
            if (n > 0) indicator.flash(`Copied ${n} characters`)
          },
          () => indicator.flash('Copy failed'),
        )
        modes.enter('normal')
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault()
        const url = clipboardTarget(getSelection()?.toString() ?? '', site.options.searchEngine)
        if (url) openTarget(url, e.shiftKey || e.key === 'P', false, indicator.flash)
        clearVisual()
        modes.enter('normal')
      } else if (!MODIFIER_KEYS.has(e.key)) {
        if (count.feed(fromEvent(e)) || moveVisual(e.key, count.take())) e.preventDefault()
      }
      return
    }

    if (hint) {
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return
      if (cancels(e)) modes.enter('normal')
      else if (e.key === 'Backspace') hint.back()
      else if (e.key === 'Enter') hint.confirm()
      else if (e.key.length === 1) hint.feed(e.key, e.shiftKey)
      return
    }

    if (MODIFIER_KEYS.has(e.key)) return

    const key = fromEvent(e)
    if (!matcher.pending && !shouldHandle(key, boundIds, keyMatching)) return

    if (!matcher.pending && count.feed(key)) {
      e.preventDefault()
      return
    }

    const r = matcher.step(key)
    indicator.prefix(matcher)
    if (r.kind === 'none') count.reset()
    if (r.kind === 'match' && dispatch(r.action, keyId(key, keyMatching), count.take())) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }

  const onKeyup = (e: KeyboardEvent) => {
    heldFromHint = false
    scroller.release(keyId(fromEvent(e), keyMatching))
  }

  let escapeHatch: ((e: KeyboardEvent) => void) | null = null
  const setHatch = (on: boolean) => {
    if (on && !escapeHatch) {
      escapeHatch = e => {
        // WebKit can remove the focused field without firing focusout.
        if (modes.current === 'insert' && !focused?.isConnected) {
          syncMode()
          if (needsKeydown(modes.current)) return onKeydown(e)
        }
        if (e.key !== 'Escape' || fromInputMethod(e)) return
        if (modes.current !== 'insert') return modes.enter('normal')
        const field = deepActiveElement(document)
        if (field && !ownsEscape(field)) (field as HTMLElement).blur()
      }
      document.addEventListener('keydown', escapeHatch, true)
    } else if (!on && escapeHatch) {
      document.removeEventListener('keydown', escapeHatch, true)
      escapeHatch = null
    }
  }

  let attached = false
  const attach = () => {
    if (attached) return
    document.addEventListener('keydown', onKeydown, true)
    document.addEventListener('keyup', onKeyup, true)
    attached = true
  }
  const detach = () => {
    if (!attached) return
    document.removeEventListener('keydown', onKeydown, true)
    document.removeEventListener('keyup', onKeyup, true)
    attached = false
    cancelPrefix()
    scroller.releaseAll()
  }
  modes.onChange((next, prev) => {
    if (needsKeydown(next)) attach()
    else detach()
    setHatch(next === 'passthrough' || next === 'insert')
    indicator.mode(next)
    count.reset()
    if (prev === 'hint' && next !== 'hint') {
      hint?.cancel()
      hint = null
      heldFromHint = true
    }
    if (prev === 'pending' && next !== 'pending') awaitingMark = null
  })

  // A key held while the window loses focus never sends its keyup.
  const releaseKeys = () => {
    cancelInput()
    scroller.releaseAll()
  }
  window.addEventListener('blur', releaseKeys)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseKeys()
  })

  let focused: Element | null = null
  const attributes = new MutationObserver(() => syncMode())
  const syncMode = () => {
    if (overlayOpen) return
    const field = deepActiveElement(document)
    if (focused !== field) {
      attributes.disconnect()
      focused = field
      if (field) attributes.observe(field, { attributeFilter: ['role', 'type', 'contenteditable'] })
      // Focus moves within a shadow root do not reach the document.
      let root = field?.shadowRoot ?? field?.getRootNode()
      while (root instanceof ShadowRoot) {
        watchFocus(root)
        root = root.host.getRootNode()
      }
    }
    modes.enter(modeForFocus(field))
  }
  const onFocus = () => {
    pane = null
    syncMode()
  }
  const onFocusOut = () => queueMicrotask(syncMode)
  const watchFocus = (root: Document | ShadowRoot) => {
    // WebKit fires focus without focusin on native date and time inputs.
    root.addEventListener('focus', onFocus, true)
    root.addEventListener('focusout', onFocusOut, true)
  }

  watchFocus(document)
  syncMode()
  if (needsKeydown(modes.current)) attach()

  if (window === top) {
    chrome.runtime.onMessage.addListener(msg => {
      const m = msg as { type?: unknown; x?: number; y?: number } | null
      if (m?.type === 'scrollTo') window.scrollTo(m.x ?? 0, m.y ?? 0)
      if (m?.type !== 'focusTop') return
      // WebKit can leave the iframe focused if it blurs before its parent window takes focus.
      const frame = document.activeElement
      window.focus()
      if (frame instanceof HTMLIFrameElement) frame.blur()
    })
  }

  document.documentElement.dataset.vimplug = 'on'
}

if (!window.__vimplugLoaded) {
  window.__vimplugLoaded = true
  // Before main() awaits the config: registration order decides who wins a focus fight.
  shieldOurFocus()
  void main()
}
