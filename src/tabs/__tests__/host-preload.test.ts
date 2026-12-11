// First-open drawer panel warmup. Canvas must relay Lumiverse's
// useDrawerTabPreload props (code-only) and must not mount the panel.

import { readFileSync } from 'fs'
import { join } from 'path'
import { relayHostDrawerTabIntent, preloadHostDrawerTab, bindHostDrawerTabWarmup } from '../host-preload'

const doc = (globalThis as { document?: { querySelector: (sel: string) => unknown } }).document
  ?? { querySelector: (_sel: string) => null }
;(globalThis as { document: typeof doc }).document = doc

let passed = 0
let failed = 0
function assert(cond: unknown, msg: string) {
  if (cond) passed++
  else { console.error('FAIL:', msg); failed++ }
}

type HandlerEvent = { isPrimary?: boolean; button?: number; pointerType?: string; target?: unknown }
type Fake = {
  attrs: Record<string, string>
  listeners: Map<string, Array<(event: unknown) => void>>
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  addEventListener(type: string, fn: (event: unknown) => void): void
  fire(type: string, event: unknown): void
  __reactFiber$warm?: { memoizedProps?: Record<string, unknown>; pendingProps?: Record<string, unknown> }
}

function fake(id?: string): Fake {
  const el: Fake = {
    attrs: {},
    listeners: new Map(),
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name]! : null },
    setAttribute(name, value) { this.attrs[name] = value },
    addEventListener(type, fn) {
      const list = this.listeners.get(type) ?? []
      list.push(fn)
      this.listeners.set(type, list)
    },
    fire(type, event) {
      for (const fn of this.listeners.get(type) ?? []) fn(event)
    },
  }
  if (id) el.attrs['data-tab-id'] = id
  return el
}

const seen: HandlerEvent[] = []
const host = fake('lorebook')
host.__reactFiber$warm = {
  memoizedProps: {
    onPointerDown: (event: HandlerEvent) => { seen.push(event) },
    onPointerEnter: (event: HandlerEvent) => { seen.push({ ...event, pointerType: `enter:${event.pointerType}` }) },
  },
}

assert(relayHostDrawerTabIntent(host as unknown as Element, 'down') === true, 'relay runs onPointerDown')
assert(seen.length === 1, 'one handler call')
assert(seen[0]?.isPrimary === true, 'isPrimary true so the host hook does not ignore it')
assert(seen[0]?.button === 0, 'primary button')
assert(seen[0]?.pointerType === 'mouse', 'not a touch warmup')
assert(seen[0]?.target === host, 'target is the host button, not a dispatched event')

const quiet = fake('quiet')
assert(relayHostDrawerTabIntent(quiet as unknown as Element, 'down') === false, 'missing handler is a no-op')
host.__reactFiber$warm = {
  memoizedProps: {
    onPointerDown: () => { throw new Error('host warmup failed') },
  },
}
assert(relayHostDrawerTabIntent(host as unknown as Element, 'down') === false, 'throwing handler does not escape')

// Preferred button wins. A later sidebar match must not be required.
host.__reactFiber$warm = {
  memoizedProps: { onPointerDown: (event: HandlerEvent) => { seen.push(event) } },
}
seen.length = 0
const previousQuery = doc.querySelector
doc.querySelector = () => { throw new Error('sidebar lookup should not run') }
preloadHostDrawerTab('lorebook', host as unknown as Element)
assert(seen.length === 1, 'preferred host button warms without a sidebar scan')
doc.querySelector = previousQuery

// Anchor (no props) is skipped; the tagged sibling with the hook is used.
const anchor = fake('theme')
const tagged = fake('theme')
let taggedCalls = 0
tagged.__reactFiber$warm = {
  memoizedProps: { onPointerDown: () => { taggedCalls++ } },
}
const sidebar = {
  querySelector(sel: string) { return sel.includes('theme') ? anchor : null },
  querySelectorAll(sel: string) { return sel.includes('theme') ? [anchor, tagged] : [] },
}
doc.querySelector = (sel: string) => (
  sel === '[data-spindle-mount="sidebar"]' ? sidebar : null
)
preloadHostDrawerTab('theme', anchor as unknown as Element)
assert(taggedCalls === 1, 'scan skips the folder anchor and warms the button that has the hook')
doc.querySelector = previousQuery

// Canvas button listeners relay at event time and do not stop the pointer.
const stopped: string[] = []
const canvasBtn = fake('connections')
const hostConn = fake('connections')
let connDown = 0
let connEnter = 0
hostConn.__reactFiber$warm = {
  memoizedProps: {
    onPointerDown: () => { connDown++ },
    onPointerEnter: () => { connEnter++ },
  },
}
doc.querySelector = (sel: string) => (
  sel === '[data-spindle-mount="sidebar"]' ? {
    querySelector: () => hostConn,
    querySelectorAll: (q: string) => q.includes('connections') ? [hostConn] : [],
  } : null
)
bindHostDrawerTabWarmup(canvasBtn as unknown as HTMLElement)
bindHostDrawerTabWarmup(canvasBtn as unknown as HTMLElement)
assert(canvasBtn.listeners.get('pointerdown')?.length === 1, 'warmup listeners are installed once')
assert(canvasBtn.getAttribute('data-canvas-host-warmup') === '1', 'warmup marker set')
canvasBtn.fire('pointerdown', {
  pointerType: 'mouse', button: 0, isPrimary: true,
  stopPropagation() { stopped.push('down') },
})
canvasBtn.fire('pointerdown', { pointerType: 'touch', button: 0, isPrimary: true, stopPropagation() { stopped.push('touch') } })
canvasBtn.fire('pointerdown', { pointerType: 'mouse', button: 0, isPrimary: false, stopPropagation() { stopped.push('secondary') } })
canvasBtn.fire('pointerenter', { pointerType: 'touch', stopPropagation() { stopped.push('enter') } })
canvasBtn.fire('pointerenter', { pointerType: 'mouse', stopPropagation() { stopped.push('enter') } })
assert(connDown === 1, 'only a primary mouse pointerdown warms')
assert(connEnter === 1, 'touch enter does not warm; mouse enter does')
assert(stopped.length === 0, 'warmup listeners do not stopPropagation')
doc.querySelector = previousQuery

// Explicit id (Start menu) — the row itself has no data-tab-id.
const menu = fake()
let menuDown = 0
const menuHost = fake('regex')
menuHost.__reactFiber$warm = { memoizedProps: { onPointerDown: () => { menuDown++ } } }
doc.querySelector = (sel: string) => (
  sel === '[data-spindle-mount="sidebar"]' ? {
    querySelector: () => menuHost,
    querySelectorAll: (q: string) => q.includes('regex') ? [menuHost] : [],
  } : null
)
bindHostDrawerTabWarmup(menu as unknown as HTMLElement, () => 'regex')
assert(menu.getAttribute('data-tab-id') == null, 'explicit warmup does not stamp data-tab-id')
menu.fire('pointerdown', { pointerType: 'mouse', button: 0, isPrimary: true })
assert(menuDown === 1, 'Start-menu warmup uses the supplied live id')
doc.querySelector = previousQuery

{
  const root = join(process.cwd(), 'src')
  const preload = readFileSync(join(root, 'tabs/host-preload.ts'), 'utf8')
  const code = preload.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  assert(!code.includes('getBuiltInTabRoot'), 'warmup must not mount via getBuiltInTabRoot')
  assert(!code.includes('ensureRegistryRoot'), 'warmup must not mount via ensureRegistryRoot')
  assert(!code.includes('setDrawerTab'), 'warmup must not navigate')
  assert(!code.includes('.click('), 'warmup must not click')
  assert(!code.includes('dispatchEvent'), 'warmup must not dispatch a bubbling pointer event')
  const bind = preload.slice(preload.indexOf('export function bindHostDrawerTabWarmup'))
  for (const type of ['pointerenter', 'pointerleave', 'pointerdown', 'focus', 'blur']) {
    assert(bind.includes(`'${type}'`), `bind listens for ${type}`)
  }
  assert(!bind.includes('stopPropagation'), 'bind does not stopPropagation')

  const nav = readFileSync(join(root, 'tabs/host-navigation.ts'), 'utf8')
  const navFn = nav.slice(nav.indexOf('export function navigateHostTab'), nav.indexOf('export function observeExplicitHostNavigation'))
  const preloadAt = navFn.indexOf('preloadHostDrawerTab(')
  assert(preloadAt >= 0, 'navigateHostTab preloads')
  assert(preloadAt < navFn.indexOf('button.click()'), 'preload runs before click')
  assert(preloadAt < navFn.indexOf("callHostStoreAction('setDrawerTab'"), 'preload runs before setDrawerTab')
  assert(preloadAt < navFn.indexOf("callHostStoreAction('openDrawer'"), 'preload runs before openDrawer')

  const renderer = readFileSync(join(root, 'sidebar/main-renderer.ts'), 'utf8')
  const ensure = renderer.slice(renderer.indexOf('function ensureMirrorButton'), renderer.indexOf('export function renderMainMirrorTabs'))
  assert(ensure.includes('bindHostDrawerTabWarmup(mirror)'), 'mirror create binds warmup')
  assert(!ensure.includes('stopPropagation'), 'mirror create does not stop pointer events')
  const click = renderer.slice(renderer.indexOf('function onMirrorClick'), renderer.indexOf('function onMirrorContextMenu'))
  const warm = click.indexOf('preloadHostDrawerTab(')
  assert(warm >= 0 && warm < click.indexOf('toggleWindowByLiveId'), 'mirror click warms before the OS early return')

  const buttons = readFileSync(join(root, 'tabs/buttons.ts'), 'utf8')
  const sec = buttons.slice(buttons.indexOf('bindHostDrawerTabWarmup(btn)'), buttons.indexOf('bindHostDrawerTabWarmup(btn)') + 500)
  assert(sec.includes('preloadHostDrawerTab(tab.id)'), 'secondary click warms before show/OS')
  assert(buttons.includes('bindHostDrawerTabWarmup(btn)'), 'secondary button binds pointer warmup')

  const menu = readFileSync(join(root, 'os/start-menu.ts'), 'utf8')
  assert(menu.includes('bindHostDrawerTabWarmup(item, () => entry.liveId)'), 'Start row binds warmup without a tab id attribute')
  const menuClick = menu.slice(menu.indexOf("item.addEventListener('click'"), menu.indexOf("item.addEventListener('click'") + 280)
  assert(menuClick.indexOf('preloadHostDrawerTab(entry.liveId)') >= 0, 'Start click warms before the async launch')
  assert(menuClick.indexOf('preloadHostDrawerTab(entry.liveId)') < menuClick.indexOf('hideStartMenu()'), 'Start warmup starts before the menu closes')
}

if (failed > 0) {
  console.error(`FAILED: ${failed}`)
  process.exitCode = 1
} else {
  console.log(`PASS: ${passed}/${passed + failed}`)
}
