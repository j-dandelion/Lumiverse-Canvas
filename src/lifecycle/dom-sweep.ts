// Final DOM sweep for extension teardown.
//
// Individual features remove what they know about, but a hard-coded list in
// setup.ts went stale: after disabling Canvas, a dozen <style> sheets, the
// welcome-reflow root class and several --sidebar-ux-* root variables were
// left behind (finding 8 of the 2026-12-05 staging bug hunt). Every Canvas
// sheet, root class and root variable uses one of these prefixes, so one
// prefix sweep after the cleanup chain catches whatever a feature missed.

const PREFIXES = ['sidebar-ux-', 'canvas-'] as const

const hasPrefix = (name: string) => PREFIXES.some((p) => name.startsWith(p))

export function sweepCanvasDom(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc) return
  for (const style of Array.from(doc.querySelectorAll<HTMLStyleElement>('style[id]'))) {
    if (hasPrefix(style.id)) style.remove()
  }
  for (const el of [doc.documentElement, doc.body]) {
    if (!el) continue
    for (const cls of Array.from(el.classList)) if (hasPrefix(cls)) el.classList.remove(cls)
    const style = el.style
    const vars: string[] = []
    for (let i = 0; i < style.length; i++) {
      const prop = style.item(i)
      if (prop.startsWith('--') && hasPrefix(prop.slice(2))) vars.push(prop)
    }
    for (const prop of vars) style.removeProperty(prop)
  }
}
