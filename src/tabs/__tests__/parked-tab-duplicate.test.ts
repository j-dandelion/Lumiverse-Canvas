// 2026-11-01: organization drag parks the secondary button in the main strip.
// Unassign must remove that node and must not remove the mirror button.

import { removeSecondaryTabButton } from '../buttons'
import { shouldSweepMainStripChild } from '../../sidebar/main-renderer'

let passed = 0
let failed = 0
function assert(cond: unknown, msg: string) {
  if (cond) passed++
  else { console.error('FAIL:', msg); failed++ }
}

function button(id: string, classes: string[] = []): { removed: boolean; classList: { contains: (c: string) => boolean }; remove: () => void } {
  const set = new Set(classes)
  const node = {
    removed: false,
    classList: { contains: (c: string) => set.has(c) },
    remove() { node.removed = true },
  }
  return node
}

const parked = button('lorebook')
const mirror = button('lorebook', ['sidebar-ux-main-tab-mirror-btn'])
const previous = globalThis.document
const root = {
  classList: { remove() {} },
  style: { removeProperty() {}, setProperty() {} },
}
globalThis.window = {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
} as unknown as Window & typeof globalThis
globalThis.document = {
  documentElement: root,
  querySelector: () => null,
  querySelectorAll(sel: string) {
    return sel.includes('lorebook') && sel.includes('sidebar-ux-tab-list-main') ? [parked, mirror] : []
  },
} as unknown as Document

removeSecondaryTabButton('lorebook')
assert(parked.removed, 'parked secondary button in the main strip is removed')
assert(!mirror.removed, 'mirror button is kept')
await new Promise(resolve => setTimeout(resolve, 20))
void previous

function sweepEl(tag: string, attrs: Record<string, string>, classes: string[] = []): HTMLElement {
  return {
    tagName: tag,
    classList: { contains: (c: string) => classes.includes(c) },
    getAttribute: (name: string) => attrs[name] ?? null,
  } as unknown as HTMLElement
}

assert(shouldSweepMainStripChild(sweepEl('BUTTON', { 'data-tab-id': 'lorebook', 'data-canvas-organization': 'builtin:lorebook' }), false), 'organization marker does not keep a parked tab button')
assert(!shouldSweepMainStripChild(sweepEl('BUTTON', { 'data-tab-id': 'lorebook' }, ['sidebar-ux-main-tab-mirror-btn']), false), 'mirror button is not swept')
assert(!shouldSweepMainStripChild(sweepEl('BUTTON', { 'data-canvas-organization': 'folder:1' }), false), 'folder chrome without a tab id is kept')
assert(shouldSweepMainStripChild(sweepEl('DIV', {}), false), 'unmarked junk is still swept')

if (failed > 0) {
  console.error(`FAILED: ${failed}`)
  process.exitCode = 1
}
console.log(`PASS: ${passed}/${passed + failed}`)
