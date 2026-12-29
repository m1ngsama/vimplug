import './style.css'
import { ACTIONS, type ActionGroup } from '../shared/actions.ts'
import { readDsl, writeDsl } from '../shared/storage.ts'
import { resolveForHost, disabledHosts, DEFAULT_DSL, OPTION_SCHEMA } from '../shared/config.ts'
import { parse } from '../shared/dsl/parse.ts'
import { parseKeys, toNotation } from '../shared/keys.ts'
import { Matcher, type Binding } from '../shared/matcher.ts'
import { fromEvent } from '../content/event-keys.ts'
import { rebind, unbind, setOption, toggleSite } from '../shared/dsl/edits.ts'
import { labelFor } from './labels.ts'
import { resolveTheme, applyTheme } from '../shared/theme.ts'

const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches

const GROUPS: ActionGroup[] = ['Scroll', 'Navigation', 'Tabs', 'Open', 'Media', 'Modes']

let src = ''
let view: 'keys' | 'text' = 'keys'
let capturing: { action: string; warning?: string } | null = null

const app = document.body
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

let statusNode: HTMLElement

async function save(next: string): Promise<void> {
  src = next
  await writeDsl(src)
  statusNode.textContent = 'Saved'
  setTimeout(() => (statusNode.textContent = ''), 1400)
}

function conflict(matcher: Matcher, binding: Binding): string | undefined {
  let result
  for (const key of binding.keys) result = matcher.step(key)
  if (result?.kind === 'pending') {
    const longer = matcher.continuations()[0]!
    matcher.reset()
    return `${binding.notation} starts ${longer.notation} and cannot run on its own.`
  }
  if (result?.kind === 'match' && result.action !== binding.action) {
    const owner = ACTIONS.find(a => a.id === result.action)!
    return `${binding.notation} already runs “${owner.description}”.`
  }
}

function inspectBindings(text: string, host: string) {
  const { bindings, options, disabled } = resolveForHost(text, host)
  const bound = new Map<string, string>()
  const warnings = new Map<string, string>()
  if (disabled) return { bound, warnings, options }
  const matcher = new Matcher(bindings.normal, options.keyMatching)
  for (const b of bindings.normal) {
    if (b.notation) bound.set(b.action, b.notation)
    const warning = conflict(matcher, b)
    if (warning) warnings.set(b.action, warning)
  }
  return { bound, warnings, options }
}

function keysView(): HTMLElement {
  const { bound, warnings, options: opts } = inspectBindings(src, '')
  const main = el('main')
  main.append(
    el('p', { className: 'note' }, [
      'Click a key to rebind it, then press the key you want. Press Escape to cancel. ' +
        'Bindings match the physical key position, so they hold under an IME or a non-QWERTY layout.',
    ]),
  )

  for (const group of GROUPS) {
    main.append(el('h2', { textContent: group }))
    for (const action of ACTIONS.filter(a => a.group === group)) {
      const notation = bound.get(action.id)
      const editing = capturing?.action === action.id
      const warning = editing ? capturing?.warning : warnings.get(action.id)

      const cap = el('button', {
        className: 'cap',
        textContent: editing ? 'Press a key' : (notation ?? 'Not bound'),
      })
      if (editing) cap.dataset.capturing = ''
      if (!notation) cap.dataset.unbound = ''
      cap.addEventListener('click', () => {
        capturing = editing ? null : { action: action.id }
        render()
      })

      const clear = el('button', { className: 'clear', textContent: 'Clear' })
      clear.addEventListener('click', () => void save(unbind(src, action.id)).then(render))

      const label = el('span', {}, [
        action.description,
        ...(warning
          ? [el('span', { className: 'conflict', textContent: warning, role: 'alert' })]
          : []),
      ])

      main.append(el('div', { className: 'row' }, [cap, label, notation ? clear : el('span')]))
    }
  }

  main.append(
    el('h2', { textContent: 'Appearance' }),
    el('p', { className: 'note' }, [
      'Light and dark are separate schemes rather than a system setting: hints are drawn ' +
        'on other people\u2019s pages, so they follow your choice, not your desktop.',
    ]),
    preview(),
  )

  main.append(el('h2', { textContent: 'Settings' }))
  for (const def of OPTION_SCHEMA) {
    const current = String(opts[def.key])
    let field: HTMLElement

    if (def.type === 'boolean') {
      const box = el('input', { type: 'checkbox', checked: opts[def.key] === true })
      box.addEventListener('change', () =>
        void save(setOption(src, def.key, String(box.checked))).then(render),
      )
      field = box
    } else if (def.type === 'choice') {
      const select = el(
        'select',
        {},
        (def.choices ?? []).map(c => el('option', { value: c, textContent: c })),
      )
      select.value = current
      select.addEventListener('change', () =>
        void save(setOption(src, def.key, select.value)).then(render),
      )
      field = select
    } else if (def.type === 'color') {
      const input = el('input', { type: 'color', value: current || '#000000' })
      input.addEventListener('change', () =>
        void save(setOption(src, def.key, input.value)).then(render),
      )
      const reset = el('button', { className: 'clear', textContent: 'Reset' })
      reset.addEventListener('click', () => void save(setOption(src, def.key, '')).then(render))
      field = el('span', { className: 'colour' }, [input, current ? reset : el('span')])
    } else {
      const input = el('input', { type: def.type === 'number' ? 'number' : 'text', value: current })
      input.addEventListener('change', () =>
        void save(setOption(src, def.key, input.value)).then(render),
      )
      field = input
    }

    main.append(
      el('label', { className: 'opt' }, [
        el('span', {}, [labelFor(def.key).label, el('small', { textContent: labelFor(def.key).help })]),
        field,
      ]),
    )
  }

  main.append(
    el('h2', { textContent: 'Disabled sites' }),
    el('p', { className: 'note' }, [
      'vimplug is never loaded on these sites, so their own shortcuts keep working.',
    ]),
  )

  const hosts = disabledHosts(src)
  main.append(
    el(
      'div',
      { className: 'sites' },
      hosts.map(h => {
        const remove = el('button', { textContent: '×', title: `Enable ${h}` })
        remove.addEventListener('click', () => void save(toggleSite(src, h, false)).then(render))
        return el('span', { className: 'site' }, [h, remove])
      }),
    ),
  )

  const input = el('input', { type: 'text', placeholder: 'example.com or *.example.com' })
  const form = el('form', { className: 'add' }, [
    input,
    el('button', { type: 'submit', textContent: 'Add site' }),
  ])
  form.addEventListener('submit', e => {
    e.preventDefault()
    const host = input.value.trim()
    if (host) void save(toggleSite(src, host, true)).then(render)
  })
  main.append(form)

  return main
}

function textView(): HTMLElement {
  const area = el('textarea', { value: src, spellcheck: false })
  const errors = el('ul', { className: 'errors' })
  const warnings = el('div')
  let parsed = parse(src)
  let inspected: string | undefined

  const checkSite = () => {
    const at = area.selectionStart
    const site = parsed.stmts.find(s => s.kind === 'site' && s.span.start <= at && at < s.span.end)
    const host = site?.kind === 'site' ? site.pattern : ''
    if (host === inspected) return
    inspected = host
    const messages = inspectBindings(area.value, host).warnings
    warnings.replaceChildren(...Array.from(messages.values(), message =>
      el('p', { className: 'conflict', textContent: `${host || 'Global'} — ${message}` }),
    ))
  }

  const check = () => {
    errors.replaceChildren(
      ...parsed.errors.map(e =>
        el('li', {}, [el('b', { textContent: `line ${e.line}` }), e.message]),
      ),
    )
    inspected = undefined
    checkSite()
  }

  area.addEventListener('selectionchange', checkSite)
  // Safari before 18 only dispatches selectionchange on the document.
  area.addEventListener('click', checkSite)
  area.addEventListener('keyup', checkSite)
  area.addEventListener('input', () => {
    parsed = parse(area.value)
    check()
  })
  area.addEventListener('blur', () => void save(area.value))

  const reset = el('button', { className: 'reset', textContent: 'Restore defaults' })
  reset.addEventListener('click', () => void save(DEFAULT_DSL).then(render))

  const download = el('button', { className: 'reset', textContent: 'Export to a file' })
  download.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([src], { type: 'text/plain' }))
    const link = el('a', { href: url, download: 'vimplug.conf' })
    link.click()
    URL.revokeObjectURL(url)
  })

  const picker = el('input', { type: 'file', accept: '.conf,.txt,text/plain', hidden: true })
  picker.addEventListener('change', () => {
    const file = picker.files?.[0]
    if (file) void file.text().then(text => save(text).then(render))
  })
  const upload = el('button', { className: 'reset', textContent: 'Import from a file' })
  upload.addEventListener('click', () => picker.click())

  const main = el('main', {}, [
    el('p', { className: 'note' }, [
      'This text is the configuration. The Keys view edits it in place, so your comments ' +
        'and layout survive. Place the cursor in a site block to check its key conflicts. ' +
        'Changes save when you click away.',
    ]),
    area,
    errors,
    warnings,
    el('h2', { textContent: 'Move it between machines' }),
    el('div', { className: 'sites' }, [download, upload, picker]),
    el('h2', { textContent: 'Start over' }),
    reset,
  ])
  check()
  return main
}

function preview(): HTMLElement {
  const hint = el('span', { className: 'cap preview-cap', textContent: 'fj' })
  hint.style.background = 'var(--vp-accent)'
  hint.style.color = 'var(--vp-accent-fg)'
  hint.style.borderColor = 'var(--vp-accent-fg)'

  return el('div', { className: 'preview' }, [
    hint,
    el('div', { className: 'preview-row' }, [
      el('span', {}, ['Open a URL or search']),
      el('span', { className: 'sub', textContent: 'tab  https://example.com' }),
    ]),
    el('span', { className: 'preview-mark', textContent: 'a search match' }),
  ])
}

function render(): void {
  applyTheme(
    document.documentElement,
    resolveTheme(resolveForHost(src, '').options, prefersDark()),
  )
  statusNode = statusNode ?? el('span', { className: 'status' })

  const tab = (id: 'keys' | 'text', text: string) => {
    const b = el('button', { textContent: text })
    b.setAttribute('aria-selected', String(view === id))
    b.addEventListener('click', () => {
      view = id
      capturing = null
      render()
    })
    return b
  }

  app.replaceChildren(
    el('header', { className: 'bar' }, [
      el('h1', { textContent: 'vimplug' }),
      statusNode,
      el('nav', { className: 'tabs' }, [tab('keys', 'Keys'), tab('text', 'Text')]),
    ]),
    view === 'keys' ? keysView() : textView(),
  )
}

window.addEventListener(
  'keydown',
  e => {
    if (!capturing) return
    e.preventDefault()
    e.stopPropagation()

    if (e.key === 'Escape') {
      capturing = null
      render()
      return
    }
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
    const { action } = capturing
    const notation = toNotation(fromEvent(e))
    const keys = parseKeys(notation)
    const remaining = resolveForHost(unbind(src, action), '')
    const matcher = new Matcher(remaining.bindings.normal, remaining.options.keyMatching)
    const warning = keys ? conflict(matcher, { action, keys, notation }) : 'Unsupported key.'
    if (warning) {
      capturing.warning = `${warning} Press another key or Escape to cancel.`
      render()
      return
    }
    capturing = null
    void save(rebind(src, action, notation)).then(render)
  },
  true,
)

async function main(): Promise<void> {
  src = await readDsl()
  render()
}

void main()
