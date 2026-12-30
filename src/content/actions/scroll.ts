import { advance, frameClock, push, settled, SETTLE_MS, type AxisState, type ScrollOptions } from './scroll-physics.ts'
import { resolveScrollBox, windowBox, type ScrollBox } from './scroll-target.ts'

const SLOW_FRAME_THRESHOLD = 1.8 * (1000 / 60) // ~30ms: a frame that took 1.8× the expected period

// Intercepts pointer hit-testing during fast scrolling to prevent hover repaints from
// competing with scroll compositing. Attached to its own shadow root so it never affects
// the page's own event handling or CSS cascade.
class ScrollShield {
  #host: HTMLElement | null = null

  attach(): void {
    if (this.#host?.isConnected) return
    const host = document.createElement('div')
    host.dataset.vimplugUi = ''
    const shadow = host.attachShadow({ mode: 'closed' })
    const shield = document.createElement('div')
    shield.style.cssText = 'position:fixed;inset:0;z-index:2147483645;pointer-events:auto'
    shadow.append(shield)
    document.documentElement.append(host)
    this.#host = host
  }

  detach(): void {
    this.#host?.remove()
    this.#host = null
  }
}


interface ScrollDelta {
  top: number
  left: number
}

export function scrollDelta(
  action: string,
  opts: { scrollStep: number },
  v: Omit<ScrollBox, 'to'>,
  count = 1,
): ScrollDelta | null {
  const d = opts.scrollStep
  const half = v.height / 2
  switch (action) {
    case 'scrollToTop':
      return { top: 0 - v.scrollY, left: 0 }
    case 'scrollToBottom':
      return { top: Math.max(0, v.maxY - v.scrollY), left: 0 }
    case 'scrollToPercent':
      return { top: (v.maxY * Math.min(count, 100)) / 100 - v.scrollY, left: 0 }
    case 'scrollToStart':
      return { top: 0, left: 0 - v.scrollX }
    case 'scrollToEnd':
      return { top: 0, left: Math.max(0, v.maxX - v.scrollX) }
    case 'scrollDown':
      return { top: d, left: 0 }
    case 'scrollUp':
      return { top: -d, left: 0 }
    case 'scrollRight':
      return { top: 0, left: d }
    case 'scrollLeft':
      return { top: 0, left: -d }
    case 'scrollHalfDown':
      return { top: half, left: 0 }
    case 'scrollHalfUp':
      return { top: -half, left: 0 }
    case 'scrollPageDown':
      return { top: v.height, left: 0 }
    case 'scrollPageUp':
      return { top: -v.height, left: 0 }
    default:
      return null
  }
}

const ABSOLUTE = new Set([
  'scrollToTop',
  'scrollToBottom',
  'scrollToPercent',
  'scrollToStart',
  'scrollToEnd',
])

const idle = (): AxisState => ({ current: 0, target: 0, speed: 0, dir: 0, heldMs: 0, step: 0 })

export class Scroller {
  #axes: Record<'x' | 'y', AxisState> = { x: idle(), y: idle() }
  #held = new Map<string, { axis: 'x' | 'y'; dir: -1 | 1; step: number }>()
  #origin = { x: 0, y: 0 }
  #seen = { x: 0, y: 0 }
  #frame: number | null = null
  #last = 0
  readonly #tick = frameClock()
  readonly #shield = new ScrollShield()
  #slowFrames = 0

  readonly #opts: () => ScrollOptions

  readonly #focused: () => Element | null
  #box: ScrollBox = windowBox()

  readonly #clicked: () => Element | null

  constructor(
    opts: () => ScrollOptions,
    focused: () => Element | null = () => null,
    clicked: () => Element | null = () => null,
  ) {
    this.#opts = opts
    this.#focused = focused
    this.#clicked = clicked
  }

  press(action: string, keyId: string | null, count = 1): boolean {
    const probe = scrollDelta(action, this.#opts(), windowBox())
    if (!probe) return false
    const horizontal = probe.left !== 0 || action === 'scrollToStart' || action === 'scrollToEnd'
    const axis = horizontal ? 'x' : 'y'
    const dir: -1 | 1 = (probe.left || probe.top) >= 0 ? 1 : -1
    if (settled(this.#axes.x) && settled(this.#axes.y)) {
      // An absolute motion's direction depends on the pane we have yet to choose.
      const direction = ABSOLUTE.has(action) ? undefined : dir
      this.#box = resolveScrollBox(this.#focused(), axis, direction, this.#clicked())
    }

    const raw = scrollDelta(action, this.#opts(), this.#box, count)
    if (!raw) return false
    const scale = ABSOLUTE.has(action) ? 1 : count
    const delta = { top: raw.top * scale, left: raw.left * scale }

    if (keyId !== null && this.#held.has(keyId)) return true

    if (ABSOLUTE.has(action)) this.#cancelMotion()

    if (delta.top !== 0) this.#axes.y = push(this.#axes.y, delta.top)
    if (delta.left !== 0) this.#axes.x = push(this.#axes.x, delta.left)

    if (keyId !== null && !ABSOLUTE.has(action)) {
      const step = Math.abs(delta.top || delta.left)
      this.#axes[axis] = { ...this.#axes[axis], dir, step, heldMs: 0 }
      this.#held.set(keyId, { axis, dir, step })
    }

    if (this.#frame !== null) {
      // A rAF loop is already running. Cancel it, then call #step immediately so
      // this new delta is painted now rather than waiting for the next callback.
      // #step reschedules the loop, so there is always exactly one pending rAF.
      cancelAnimationFrame(this.#frame)
      this.#frame = null
      this.#step(performance.now())
    } else {
      this.#run()
    }
    return true
  }

  release(keyId: string): void {
    const hold = this.#held.get(keyId)
    if (!hold) return
    this.#held.delete(keyId)
    const axis = this.#axes[hold.axis]
    const still = [...this.#held.values()].findLast(h => h.axis === hold.axis)
    if (still && still.dir !== axis.dir) axis.heldMs = 0
    axis.dir = still?.dir ?? 0
    axis.step = still?.step ?? 0
  }

  #cancelMotion(): void {
    this.#axes = { x: idle(), y: idle() }
    this.#anchor()
    this.#held.clear()
  }

  #anchor(): void {
    this.#origin = { x: this.#box.scrollX, y: this.#box.scrollY }
    this.#seen = { ...this.#origin }
  }

  stop(): void {
    if (this.#frame !== null) cancelAnimationFrame(this.#frame)
    this.#frame = null
    this.#cancelMotion()
    this.#shield.detach()
    this.#clearWillChange()
    this.#slowFrames = 0
  }

  releaseAll(): void {
    for (const { axis } of this.#held.values()) this.#axes[axis].dir = 0
    this.#held.clear()
  }

  #run(): void {
    if (this.#frame !== null) return
    this.#anchor()
    // Pretend one frame has already elapsed so the first #step call moves pixels
    // immediately, instead of waiting for the next rAF callback (~16ms at 60Hz).
    this.#last = performance.now() - 1000 / 60
    this.#step(performance.now())
  }

  #clearWillChange(): void {
    const el = this.#box.el
    if (el instanceof HTMLElement) el.style.removeProperty('will-change')
  }

  #step(now: number): void {
    const rawDt = now - this.#last
    const dt = this.#tick(rawDt)
    this.#last = now
    const o = this.#opts()

    for (const key of ['x', 'y'] as const) {
      this.#axes[key] = advance(this.#axes[key], dt, o)
    }
    const done = settled(this.#axes.x) && settled(this.#axes.y)

    // Safari: once the hold reaches cruise speed, apply will-change to tell the
    // compositor to promote the scroll layer, and block pointer hit-tests that
    // would otherwise trigger hover repaints on every frame.
    if (__TARGET__ === 'safari') {
      const held = this.#axes.x.heldMs > SETTLE_MS || this.#axes.y.heldMs > SETTLE_MS
      if (held) {
        const el = this.#box.el
        if (el instanceof HTMLElement) el.style.willChange = 'scroll-position'
        this.#shield.attach()
      }
    }

    // Chrome: activate the pointer shield only when frames are actually dropping
    // (two consecutive frames longer than 1.8× the expected period). On pages
    // with cheap hover effects this avoids interfering with normal interaction.
    if (__TARGET__ === 'chrome') {
      if (rawDt > SLOW_FRAME_THRESHOLD) {
        if (++this.#slowFrames >= 2) this.#shield.attach()
      } else {
        this.#slowFrames = 0
      }
    }

    // Positions are absolute: Safari floors each scroll to a zoomed pixel, and relative steps would drop that remainder every frame.
    const next = { x: 0, y: 0 }
    for (const key of ['x', 'y'] as const) {
      const at = key === 'x' ? this.#box.scrollX : this.#box.scrollY
      this.#origin[key] += at - this.#seen[key]
      const axis = this.#axes[key]
      next[key] = this.#origin[key] + (done ? axis.target : axis.current)
    }
    this.#box.to(next.x, next.y)
    this.#seen = { x: this.#box.scrollX, y: this.#box.scrollY }

    if (done) {
      this.#frame = null
      this.#axes = { x: idle(), y: idle() }
      this.#shield.detach()
      this.#clearWillChange()
      this.#slowFrames = 0
      return
    }
    this.#frame = requestAnimationFrame(t => this.#step(t))
  }
}
