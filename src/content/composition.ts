let composing = false
let justEnded = false

export function trackComposition(onStart: () => void): void {
  document.addEventListener('compositionstart', () => {
    composing = true
    onStart()
  }, true)
  document.addEventListener('compositionend', () => {
    composing = false
    justEnded = true
    setTimeout(() => (justEnded = false), 0)
  }, true)
}

// Safari can end composition before sending the final keydown.
export function fromInputMethod(e: KeyboardEvent): boolean {
  return composing || justEnded || e.isComposing || e.keyCode === 229
}
