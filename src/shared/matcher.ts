import { keyId, type Key, type KeyMatching } from './keys.ts'

export interface Binding {
  keys: Key[]
  action: string
  notation?: string
}

type MatchResult =
  | { kind: 'none' }
  | { kind: 'pending' }
  | { kind: 'match'; action: string }

interface Node {
  binding?: Binding
  children: Map<string, Node>
}

export class Matcher {
  readonly #root: Node = { children: new Map() }
  readonly #matching: KeyMatching
  #cursor: Node

  constructor(bindings: Binding[], matching: KeyMatching) {
    this.#matching = matching
    for (const b of bindings) {
      let node = this.#root
      for (const k of b.keys) {
        const id = keyId(k, matching)
        let next = node.children.get(id)
        if (!next) {
          next = { children: new Map() }
          node.children.set(id, next)
        }
        node = next
      }
      node.binding = b
    }
    this.#cursor = this.#root
  }

  get pending(): boolean {
    return this.#cursor !== this.#root
  }

  /** Return the reachable bindings under the pending prefix, shortest first. */
  continuations(): Binding[] {
    if (!this.pending) return []
    const leaves: Binding[] = []
    const queue = [...this.#cursor.children.values()]
    for (const node of queue) {
      if (node.children.size) queue.push(...node.children.values())
      else if (node.binding) leaves.push(node.binding)
    }
    return leaves
  }

  reset(): void {
    this.#cursor = this.#root
  }

  step(k: Key): MatchResult {
    const next = this.#cursor.children.get(keyId(k, this.#matching))
    if (!next) {
      this.reset()
      return { kind: 'none' }
    }
    if (next.children.size > 0) {
      this.#cursor = next
      return { kind: 'pending' }
    }
    this.reset()
    return next.binding ? { kind: 'match', action: next.binding.action } : { kind: 'none' }
  }
}
