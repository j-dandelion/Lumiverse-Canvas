// S8 WS3 — single-writer strip geometry (horizontal axis).
//
// Covers applyPinHostChrome via ensureMainPinHost (host attrs, zone width,
// edge anchors, opposite-anchor clearing) and the list chrome writer
// (absolute position, vertical set cleared, Sides re-assertion, dock-offset
// gating). Pin modules' neighbors are mocked so this suite is pure geometry.

import { describe, test, expect, mock, beforeEach } from 'bun:test'

let loc: 'sides' | 'top' | 'bottom' = 'sides'
let presence = false
let secondEnabled = true
let shellLive = true
let secondaryList: FakeEl | null = null
let side: 'left' | 'right' = 'left'
let mobile = false
let dockCalls = 0
let splitFraction = 0.5
const settingsPatches: Array<Record<string, unknown>> = []

class FakeClassList {
  private _set = new Set<string>()
  add(...cs: string[]) { for (const c of cs) this._set.add(c) }
  remove(...cs: string[]) { for (const c of cs) this._set.delete(c) }
  contains(c: string) { return this._set.has(c) }
  toggle(c: string, force?: boolean) {
    const on = force === undefined ? !this._set.has(c) : force
    if (on) this._set.add(c)
    else this._set.delete(c)
    return on
  }
}

class FakeStyle {
  private _p: Record<string, string> = {}
  private _prio: Record<string, string> = {}
  getPropertyValue(k: string) { return this._p[k] ?? '' }
  getPropertyPriority(k: string) { return this._prio[k] ?? '' }
  setProperty(k: string, v: string, priority?: string) {
    this._p[k] = v
    if (priority) this._prio[k] = priority
    else delete this._prio[k]
  }
  removeProperty(k: string) { delete this._p[k]; delete this._prio[k] }
  get top() { return this._p['top'] ?? '' }
  set top(v: string) { this._p['top'] = v }
  get bottom() { return this._p['bottom'] ?? '' }
  set bottom(v: string) { this._p['bottom'] = v }
  get left() { return this._p['left'] ?? '' }
  set left(v: string) { this._p['left'] = v }
  get right() { return this._p['right'] ?? '' }
  set right(v: string) { this._p['right'] = v }
  get width() { return this._p['width'] ?? '' }
  set width(v: string) { this._p['width'] = v }
  get height() { return this._p['height'] ?? '' }
  set height(v: string) { this._p['height'] = v }
  get position() { return this._p['position'] ?? '' }
  set position(v: string) { this._p['position'] = v }
  get flexDirection() { return this._p['flexDirection'] ?? '' }
  set flexDirection(v: string) { this._p['flexDirection'] = v }
  get borderLeft() { return this._p['borderLeft'] ?? '' }
  set borderLeft(v: string) { this._p['borderLeft'] = v }
  get borderRight() { return this._p['borderRight'] ?? '' }
  set borderRight(v: string) { this._p['borderRight'] = v }
}

class FakeEl {
  style = new FakeStyle()
  classList = new FakeClassList()
  className = ''
  children: FakeEl[] = []
  attrs = new Map<string, string>()
  parentElement: FakeEl | null = null
  firstChild: FakeEl | null = null
  childNodes: FakeEl[] = []
  isConnected = true
  setAttribute(k: string, v: string) { this.attrs.set(k, v) }
  getAttribute(k: string) { return this.attrs.get(k) ?? null }
  appendChild(c: FakeEl) { c.parentElement = this; this.children.push(c); this.childNodes.push(c); this.firstChild = this.children[0] ?? null; return c }
  insertBefore(c: FakeEl, _ref: FakeEl | null) { return this.appendChild(c) }
  removeChild(c: FakeEl) {
    this.children = this.children.filter((x) => x !== c)
    this.childNodes = this.childNodes.filter((x) => x !== c)
    this.firstChild = this.children[0] ?? null
    return c
  }
  remove() { this.parentElement = null }
  querySelector(_s: string): FakeEl | null { return null }
  querySelectorAll(_s: string): FakeEl[] { return [] }
}

// ── Module mocks (registered before the module under test is imported) ──

mock.module('../../settings/state', () => ({
  getSettings: () => ({
    moveControlsToOuterEdge: true,
    taskbarMode: true,
    secondSidebarEnabled: secondEnabled,
    horizontalSplit: splitFraction,
  }),
  setSettings: (patch: Record<string, unknown>) => {
    settingsPatches.push(patch)
    if (typeof patch.horizontalSplit === 'number') splitFraction = patch.horizontalSplit
  },
  getDrawerLocation: () => loc,
  getStripEdge: () => (loc === 'top' ? 'top' : loc === 'bottom' ? 'bottom' : null),
  isHorizontalStrip: () => loc !== 'sides',
  isTaskbarModeEnabled: () => true,
}))

mock.module('../../tabs/assignment', () => ({
  hasSecondaryAssignedTabs: () => presence,
}))

mock.module('../../store', () => ({
  getMainDrawerSide: () => side,
}))

mock.module('../../dom/lumiverse', () => ({
  getMainDrawer: () => null,
  getMainSidebar: () => null,
  getMainPanel: () => null,
}))

mock.module('../mobile-exclusion', () => ({
  isMobileViewport: () => mobile,
}))

mock.module('../secondary', () => ({
  getSecondaryDrawer: () => null,
  getSecondaryTabList: () => secondaryList,
  getSecondaryPanel: () => null,
  isSecondaryShellLive: () => shellLive,
}))

mock.module('../dock-offset', () => ({
  updateDockOffsets: () => { dockCalls++ },
}))

// ── document/window listener recording (split drag lifecycle) ──

type RecordedListener = { type: string; fn: (...args: any[]) => void }

function recorder(store: RecordedListener[]) {
  return {
    addEventListener(type: string, fn: (...args: any[]) => void) {
      store.push({ type, fn })
    },
    removeEventListener(type: string, fn: (...args: any[]) => void) {
      const i = store.findIndex((l) => l.type === type && l.fn === fn)
      if (i >= 0) store.splice(i, 1)
    },
  }
}

const docListeners: RecordedListener[] = []
const winListeners: RecordedListener[] = []

function fireRecorded(store: RecordedListener[], type: string, ev: unknown): void {
  for (const l of [...store]) if (l.type === type) l.fn(ev)
}

// ── DOM stub ──

const body = new FakeEl()
;(globalThis as any).document = {
  body,
  documentElement: { style: new FakeStyle(), classList: new FakeClassList(), clientWidth: 1000 },
  createElement: () => new FakeEl(),
  querySelector: () => null,
  querySelectorAll: () => [],
  ...recorder(docListeners),
}
;(globalThis as any).window = recorder(winListeners)

const {
  ensureMainPinHost,
  destroyMainPinHost,
  applyPinnedTabListChrome,
  clearPinnedTabListChrome,
  applyTabListPin,
  syncHorizontalSplit,
  computeSplitPct,
  getHorizontalSplitVar,
  setHorizontalSplitPct,
  setHorizontalSplitDragging,
  shouldRevealSplitHandle,
  SPLIT_REVEAL_RADIUS_PX,
  __resetPinStateForTest,
  __startSplitDragForTest,
  __finishSplitDragForTest,
} = await import('../tab-position')

const { HORIZONTAL_STRIP_CSS } = await import('../styles')

const SAFE_TOP = 'var(--app-interactive-safe-top, env(safe-area-inset-top, 0px))'
const SAFE_BOTTOM = 'env(safe-area-inset-bottom, 0px)'
const SAFE_LEFT = 'env(safe-area-inset-left, 0px)'
const SAFE_RIGHT = 'env(safe-area-inset-right, 0px)'

function freshList(): FakeEl {
  const el = new FakeEl()
  el.className = 'sidebar-ux-tab-list'
  return el
}

describe('applyPinHostChrome via ensureMainPinHost (WS3)', () => {
  beforeEach(() => {
    loc = 'sides'
    presence = false
    secondEnabled = true
    shellLive = true
    secondaryList = null
    side = 'left'
    mobile = false
    dockCalls = 0
    destroyMainPinHost()
  })

  test('vertical host: side attrs + 56px edge column', () => {
    const host = ensureMainPinHost('left')!
    expect(host.getAttribute('data-strip-axis')).toBe('vertical')
    expect(host.getAttribute('data-strip-edge')).toBe('left')
    expect(host.className).toContain('sidebar-ux-side-left')
    expect(host.style.width).toBe('56px')
    expect(host.style.getPropertyPriority('width')).toBe('important')
    expect(host.style.left).toBe('0')
    expect(host.style.right).toBe('')
    expect(host.style.top).toBe(SAFE_TOP)
    expect(host.style.bottom).toBe(SAFE_BOTTOM)
    expect(host.style.height).toBe('')
  })

  test('horizontal top solo: full width, safe-area anchor, no stale bottom', () => {
    loc = 'top'
    presence = false
    const host = ensureMainPinHost('left')!
    expect(host.getAttribute('data-strip-axis')).toBe('horizontal')
    expect(host.getAttribute('data-strip-edge')).toBe('top')
    expect(host.style.height).toBe('var(--sidebar-ux-strip-h, 56px)')
    expect(host.style.getPropertyPriority('height')).toBe('important')
    expect(host.style.top).toBe(SAFE_TOP)
    expect(host.style.bottom).toBe('')
    expect(host.style.width).toBe('100%')
    expect(host.style.left).toBe(SAFE_LEFT)
    expect(host.style.right).toBe('')
  })

  test('horizontal dual: main host stays 100% (never re-chromes), right anchor', () => {
    loc = 'bottom'
    presence = true
    shellLive = true
    secondaryList = freshList()
    const host = ensureMainPinHost('right')!
    expect(host.getAttribute('data-strip-edge')).toBe('bottom')
    expect(host.style.bottom).toBe(SAFE_BOTTOM)
    expect(host.style.top).toBe('')
    // The main host is the full-width painted base surface — presence must
    // never shrink it (the transparent overlay appears on top instead).
    expect(host.style.width).toBe('100%')
    expect(host.style.getPropertyPriority('width')).toBe('important')
    expect(host.style.zIndex).toBe('10000')
    expect(host.style.right).toBe(SAFE_RIGHT)
    expect(host.style.left).toBe('')
  })

  test('horizontal dual: presence transitions never re-chrome the main width', () => {
    loc = 'top'
    presence = true
    secondaryList = freshList()
    const withZone = ensureMainPinHost('left')!
    expect(withZone.style.width).toBe('100%')
    presence = false
    const withoutZone = ensureMainPinHost('left')!
    expect(withoutZone.style.width).toBe('100%')
  })

  test('flip horizontal → sides clears height and restores edge column', () => {
    loc = 'top'
    let host = ensureMainPinHost('left')!
    expect(host.style.height).toBe('var(--sidebar-ux-strip-h, 56px)')
    expect(host.style.getPropertyPriority('height')).toBe('important')
    loc = 'sides'
    host = ensureMainPinHost('left')!
    expect(host.getAttribute('data-strip-axis')).toBe('vertical')
    expect(host.style.height).toBe('')
    expect(host.style.width).toBe('56px')
    expect(host.style.left).toBe('0')
  })
})

describe('list chrome writer (WS3)', () => {
  beforeEach(() => {
    loc = 'sides'
    presence = false
    mobile = false
    dockCalls = 0
  })

  test('horizontal: absolute + vertical set cleared; no dock offset', () => {
    loc = 'top'
    const list = freshList()
    applyPinnedTabListChrome(list as any, 'right')
    expect(list.classList.contains('sidebar-ux-tab-list--pinned')).toBe(true)
    expect(list.style.position).toBe('absolute')
    expect(list.style.top).toBe('')
    expect(list.style.bottom).toBe('')
    expect(list.style.left).toBe('')
    expect(list.style.right).toBe('')
    expect(list.style.width).toBe('')
    expect(list.style.height).toBe('')
    expect(list.style.flexDirection).toBe('')
    expect(list.style.borderLeft).toBe('')
    expect(list.style.borderRight).toBe('')
    expect(dockCalls).toBe(0)
  })

  test('sides: re-asserts column/56px/borders and re-applies dock offsets', () => {
    loc = 'sides'
    const list = freshList()
    applyPinnedTabListChrome(list as any, 'left')
    expect(list.style.position).toBe('fixed')
    expect(list.style.width).toBe('56px')
    expect(list.style.flexDirection).toBe('column')
    // Side left → panel-facing (inner) edge is the right side.
    expect(list.style.borderRight).toBe('1px solid var(--lumiverse-primary-020)')
    expect(list.style.borderLeft).toBe('none')
    expect(dockCalls).toBe(1)
  })

  test('horizontal mobile pins; Sides-mobile force-unpins (S6 preserved)', () => {
    // Horizontal mobile: the gate no longer force-unpins.
    mobile = true
    loc = 'top'
    presence = true
    const list = freshList()
    secondaryList = list
    applyTabListPin(true, { force: true })
    expect(list.classList.contains('sidebar-ux-tab-list--pinned')).toBe(true)
    expect(list.style.position).toBe('absolute')

    // Back to Sides on mobile: force-unpin clears the pin state.
    loc = 'sides'
    applyTabListPin(true, { force: true })
    expect(list.classList.contains('sidebar-ux-tab-list--pinned')).toBe(false)
    expect(list.style.position).toBe('')
  })

  test('clear: full property reset + construction restore', () => {
    loc = 'top'
    const list = freshList()
    applyPinnedTabListChrome(list as any, 'left')
    clearPinnedTabListChrome(list as any)
    expect(list.classList.contains('sidebar-ux-tab-list--pinned')).toBe(false)
    expect(list.style.position).toBe('')
    expect(list.style.top).toBe('')
    expect(list.style.bottom).toBe('')
    expect(list.style.left).toBe('')
    expect(list.style.right).toBe('')
    expect(list.style.width).toBe('56px')
    expect(list.style.flexDirection).toBe('column')
    expect(list.style.borderLeft).toBe('')
    expect(list.style.borderRight).toBe('')
  })
})

// ── Top/Bottom split (2026-09-16) ──
//
// One full-width painted surface (main host, always 100%) + a transparent
// secondary overlay anchored to its screen edge. `--sidebar-ux-hsplit` is the
// boundary; the main list's lane padding consumes the same value. The var is
// written by syncHorizontalSplit and removed whenever the zone is absent.
describe('horizontal split var + overlay (2026-09-16)', () => {
  beforeEach(() => {
    loc = 'sides'
    presence = false
    secondEnabled = true
    shellLive = true
    secondaryList = null
    side = 'left'
    mobile = false
    splitFraction = 0.5
    settingsPatches.length = 0
    __resetPinStateForTest()
    document.documentElement.style.removeProperty('--sidebar-ux-hsplit')
  })

  test('sync writes the fraction as a percent when horizontal + zone present', () => {
    loc = 'top'
    presence = true
    secondaryList = freshList()
    splitFraction = 0.3
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('30%')
  })

  test('sync removes the var outside horizontal or without a zone', () => {
    loc = 'top'
    presence = true
    secondaryList = freshList()
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('50%')

    presence = false
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('')

    presence = true
    loc = 'sides'
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('')
  })

  test('computeSplitPct clamps to the persisted [10, 90] domain', () => {
    expect(computeSplitPct(0.05, 1000)).toBe(10)
    expect(computeSplitPct(0.95, 1000)).toBe(90)
    expect(computeSplitPct(0.5, 400)).toBe(50)
    // 64px of a 400px strip → 16% floor.
    expect(computeSplitPct(0.02, 400)).toBe(16)
    expect(computeSplitPct(0.98, 400)).toBe(84)
    expect(computeSplitPct(Number.NaN, 1000)).toBe(50)
  })

  test('computeSplitPct lands exactly on the persisted bounds (no release snap)', () => {
    expect(computeSplitPct(1, 1920)).toBe(90)
    expect(computeSplitPct(0, 1920)).toBe(10)
  })

  test('computeSplitPct keeps the 64px/side floor on narrow strips', () => {
    expect(computeSplitPct(1, 500)).toBe(87.2)
    expect(computeSplitPct(0, 500)).toBe(12.8)
  })

  test('computeSplitPct falls back to the middle on a degenerate basis', () => {
    // Basis narrower than 2×SPLIT_MIN_SIDE_PX (128): the 64px/side floor
    // cannot fit, so the algebra would return a non-positive max. A stale
    // vertical main host (56px) produced -14.29% and collapsed the secondary
    // overlay until the next model commit (live bug 2026-09-17). The
    // degenerate branch ignores the requested fraction.
    expect(computeSplitPct(0.5, 56)).toBe(50)
    expect(computeSplitPct(0.9, 64)).toBe(50)
    expect(computeSplitPct(1, 64)).toBe(50)
    expect(computeSplitPct(0.5, 100)).toBe(50)
  })

  test('basis guard: a stale vertical main host is not used as the basis', () => {
    // Sides + taskbar chrome: the main host is the vertical 56px strip.
    loc = 'sides'
    const host = ensureMainPinHost('left')!
    expect(host.getAttribute('data-strip-axis')).toBe('vertical')
    // The rect a real vertical host reports while the split sync runs
    // mid-flip (before reconcileMainTabListPin re-chromes it horizontal).
    ;(host as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({
      width: 56,
      height: 800,
      left: 0,
      right: 56,
      top: 0,
      bottom: 800,
      x: 0,
      y: 0,
    })
    // Flip to Top: the sync must use the viewport (clientWidth 1000 in this
    // harness) — not the stale rect. Pre-fix this wrote '-14.29%'; with only
    // the degenerate guard it would write '50%' (persisted fraction lost).
    loc = 'top'
    presence = true
    secondaryList = freshList()
    splitFraction = 0.3
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('30%')
  })

  test('computeSplitPct ignores the 64px floor once 10% is wider', () => {
    expect(computeSplitPct(1, 700)).toBe(90)
  })

  test('drag live-writes the var; reconciles cannot clobber it while dragging', () => {
    loc = 'top'
    presence = true
    secondaryList = freshList()
    splitFraction = 0.3
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('30%')

    setHorizontalSplitDragging(true)
    setHorizontalSplitPct(40)
    splitFraction = 0.6
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('40%')

    // Invalid live values are ignored (no NaN% widths).
    setHorizontalSplitPct(Number.NaN)
    expect(getHorizontalSplitVar()).toBe('40%')

    setHorizontalSplitDragging(false)
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('60%')
  })

  test('pin creates the handle on the secondary host; unpin removes it', () => {
    loc = 'top'
    presence = true
    const list = freshList()
    const drawerParent = new FakeEl()
    drawerParent.appendChild(list)
    secondaryList = list

    applyTabListPin(true, { force: true })
    const host = list.parentElement!
    expect(host).not.toBe(drawerParent)
    const handle = host.children.find((c) => c.className.includes('sidebar-ux-hsplit-handle'))
    expect(!!handle).toBe(true)
    expect(handle!.getAttribute('role')).toBe('separator')
    // Secondary overlay host paints above the main base surface and is sized
    // by the split var. `!important` inline: stale theme CSS with a sheet
    // `!important` width must not freeze the split (live bug 2026-09-16).
    expect(host.style.zIndex).toBe('10001')
    expect(host.style.width).toBe('var(--sidebar-ux-hsplit, 50%)')
    expect(host.style.getPropertyPriority('width')).toBe('important')
    expect(host.style.height).toBe('var(--sidebar-ux-strip-h, 56px)')
    expect(host.style.getPropertyPriority('height')).toBe('important')

    applyTabListPin(false, { force: true })
    expect(host.children.some((c) => c.className.includes('sidebar-ux-hsplit-handle'))).toBe(false)
  })
})

// S8 regression (live bug 2026-09-13): the right-side horizontal strip was
// scroll-locked. `justify-content: flex-end` on a scroll container pushes the
// overflow past the inline-start edge, which is not part of the scrollable
// region — scrollWidth collapses to clientWidth, max scrollLeft is 0, and the
// earliest tabs get clipped and are unreachable. Right-anchoring must instead
// come from `margin-left: auto` (+ flex-start), which absorbs only positive
// free space: anchored while the tabs fit, fully scrollable once they
// overflow. 2026-09-15: the auto margin lives on an always-present `::before`
// pseudo spacer, not on a button (button-identity stamping broke repeatedly —
// hidden button, removed button, DnD placeholder exclusion).
describe('HORIZONTAL_STRIP_CSS right-anchor scrollability (S8 regression)', () => {
  // Rule blocks only — strip comments so the explanatory text cannot satisfy
  // or fail the assertions.
  const blocks = HORIZONTAL_STRIP_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .filter((b) => b.trim().length > 0)

  test('right-side scroller rules use flex-start, never flex-end', () => {
    const rightAnchorRules = blocks.filter(
      (b) => b.includes('sidebar-ux-side-right') && b.includes('justify-content'),
    )
    // Both horizontal scrollers (main section + secondary outer list).
    expect(rightAnchorRules.length).toBeGreaterThanOrEqual(2)
    for (const rule of rightAnchorRules) {
      expect(rule).not.toContain('flex-end')
      expect(rule).toContain('flex-start')
    }
  })

  test('right-side clusters anchor via the always-present pseudo spacer', () => {
    const pseudoRules = blocks.filter(
      (b) => b.includes('sidebar-ux-side-right') && b.includes('::before'),
    )
    // One per scroller variant (inner main section + leaf list).
    expect(pseudoRules.length).toBeGreaterThanOrEqual(2)
    for (const rule of pseudoRules) {
      expect(rule).toContain("content: ''")
      expect(rule).toContain('margin: 0 0 0 auto')
    }
  })

  // 2026-09-15 (final form): the anchor is CSS-only. The button-identity
  // lifecycle (STRIP_ANCHOR_CLASS / restampStripAnchor) is retired — it broke
  // three times in three days (hidden first button, removed button, DnD
  // placeholder exclusion) and the last one settled the drop overlay on the
  // un-anchored slot.
  test('the button-identity anchor lifecycle is retired', () => {
    expect(HORIZONTAL_STRIP_CSS).not.toContain('sidebar-ux-strip-anchor')
  })
})

// Live feedback 2026-09-14: in Top/Bottom mode the Settings dock sat at the
// cluster's INNER end — with both zones present that is the middle of the
// bar. It must instead sit flush against the drawer-side screen edge with
// the tabs growing inward and the divider facing them. The dock is visually
// BEFORE the tabs on a left-side host (order:-1; DOM order is [main,
// bottom]) and AFTER them on a right-side host (plain order).
describe('HORIZONTAL_STRIP_CSS settings dock placement (live feedback 2026-09-14)', () => {
  const blocks = HORIZONTAL_STRIP_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .filter((b) => b.trim().length > 0)

  const dockBlock = (side: 'left' | 'right') =>
    blocks.find(
      (b) =>
        b.includes(`sidebar-ux-side-${side}`) && b.includes('sidebar-ux-tab-list-bottom'),
    ) ?? ''

  test('left-side dock is ordered before the tabs, divider facing them', () => {
    const rule = dockBlock('left')
    expect(rule).toContain('order: -1')
    expect(rule).toContain('border-right: 1px solid')
    // Inner-side values cleared so the S6 mobile sheet cannot re-add them.
    expect(rule).toContain('border-left: none')
    expect(rule).toContain('margin-left: 0')
    expect(rule).toContain('padding-left: 0')
  })

  test('right-side dock stays at the edge, divider facing the tabs', () => {
    const rule = dockBlock('right')
    expect(rule).toContain('order: 0')
    expect(rule).toContain('border-left: 1px solid')
    expect(rule).toContain('border-right: none')
    expect(rule).toContain('margin-right: 0')
    expect(rule).toContain('padding-right: 0')
  })
})

// Live bug 2026-09-15: the Top/Bottom strip reserve put margin-top/bottom
// on `_chatColumn_` ALONE. The host `.body` is a flex ROW, so a cross-axis
// margin does not reduce the column's height — the column became
// 100% + 56px and the host's `overflow: clip` cut off the composer (TOP) or
// the composer sat under the strip (BOTTOM). The reserve must also land on
// `_chatColumnInner_` (a column-flex child with default flex-shrink), which
// shrinks to 100% - 56 and keeps the composer inside the visible lane.
describe('HORIZONTAL_STRIP_CSS chat top/bottom reserve (live bug 2026-09-15)', () => {
  const blocks = HORIZONTAL_STRIP_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .filter((b) => b.trim().length > 0)

  test('inner reserve exists for BOTH edges (the composer fix)', () => {
    const innerRule = blocks.find((b) => b.includes('_chatColumnInner_')) ?? ''
    expect(innerRule).toContain('sidebar-ux-location-top')
    expect(innerRule).toContain('sidebar-ux-location-bottom')
    expect(innerRule).toContain('margin-bottom: var(--sidebar-ux-strip-h, 56px) !important')
  })

  // Theme Studio "strong" overrides compile to :where(base) + 2 :not(#id)
  // guards with !important — an unguarded Canvas rule loses on specificity
  // and the reserve silently disappears (verified against a live TS project
  // that sets a strong margin-bottom on _chatColumnInner_). The guards are
  // inert for matching; they exist purely as the 2-ID authority tier.
  test('reserve rules carry the authority specificity tier', () => {
    const owned = blocks.filter(
      (b) => b.includes('_chatColumn_') || b.includes('_chatColumnInner_'),
    )
    expect(owned.length).toBeGreaterThanOrEqual(3)
    for (const rule of owned) {
      expect(rule).toContain(':not(#__theme_studio_authority_a__)')
      expect(rule).toContain(':not(#__theme_studio_authority_b__)')
    }
  })

  // Same authority tier for the LandingPage reserve rules (L3): they own the
  // same top/bottom reserve as the chat rules and were the only unguarded
  // pair — a strong themed margin on the landing component silently dropped
  // the reserve.
  test('landing-page reserve rules carry the authority specificity tier', () => {
    const owned = blocks.filter((b) => b.includes('[data-component="LandingPage"]'))
    expect(owned.length).toBeGreaterThanOrEqual(2)
    for (const rule of owned) {
      expect(rule).toContain(':not(#__theme_studio_authority_a__)')
      expect(rule).toContain(':not(#__theme_studio_authority_b__)')
    }
  })

  test('outer chat rules are retained (top margin pushes past the strip)', () => {
    const outerRules = blocks.filter(
      (b) => b.includes('_chatColumn_') && !b.includes('_chatColumnInner_'),
    )
    const topRule = outerRules.find((b) => b.includes('sidebar-ux-location-top')) ?? ''
    const bottomRule = outerRules.find((b) => b.includes('sidebar-ux-location-bottom')) ?? ''
    expect(topRule).toContain('margin-top: var(--sidebar-ux-strip-h, 56px) !important')
    expect(bottomRule).toContain('margin-bottom: var(--sidebar-ux-strip-h, 56px) !important')
  })
})

// 2026-09-15 (six-concerns #2): the horizontal strip gets a 1px chat-facing
// separator line in the same primary-020 token as the panel↔chat border. It
// is an inset box-shadow (a real border would overflow the 56px strip
// arithmetic / clip the 48px buttons). User-tuned from 2px to 1px.
describe('HORIZONTAL_STRIP_CSS chat-facing strip edge (six-concerns #2)', () => {
  const blocks = HORIZONTAL_STRIP_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .filter((b) => b.trim().length > 0)

  test('top strip carries an inset bottom edge in primary-020', () => {
    const rule = blocks.find(
      (b) => b.includes('sidebar-ux-location-top') && b.includes('box-shadow: inset 0 -1px 0'),
    ) ?? ''
    expect(rule).toContain('> .sidebar-ux-tab-list')
    expect(rule).toContain('box-shadow: inset 0 -1px 0 var(--lumiverse-primary-020) !important')
  })

  test('bottom strip carries an inset top edge in primary-020', () => {
    const rule = blocks.find(
      (b) => b.includes('sidebar-ux-location-bottom') && b.includes('box-shadow: inset 0 1px 0'),
    ) ?? ''
    expect(rule).toContain('> .sidebar-ux-tab-list')
    expect(rule).toContain('box-shadow: inset 0 1px 0 var(--lumiverse-primary-020) !important')
  })
})

// 2026-09-15: the OS Start in the second drawer lives in a
// `.sidebar-ux-tab-list-bottom` dock (exactly like the main drawer's Settings
// dock), so the generic dock rules above own its divider in Top/Bottom — no
// Start-specific border rules exist any more. This guards against
// reintroducing button chrome for the divider.
describe('HORIZONTAL_STRIP_CSS Start divider is dock-owned (2026-09-15)', () => {
  test('no Start-specific divider rules remain', () => {
    const blocks = HORIZONTAL_STRIP_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .filter((b) => b.trim().length > 0)
    const startRules = blocks.filter((b) => b.includes('data-canvas-os-start'))
    // The 48×48 sizing block and the CSS-owned end-order blocks (2026-09-15)
    // are the Start-specific rules; none may carry divider chrome.
    expect(startRules.some((r) => r.includes('width: 48px'))).toBe(true)
    for (const rule of startRules) {
      expect(rule).not.toContain('border-top')
      expect(rule).not.toContain('border-right')
      expect(rule).not.toContain('border-left')
    }
  })
})

// 2026-09-16: dual-drawer split. The secondary overlay must paint nothing of
// its own (the main list is the single surface, so a second translucent
// separator shadow would darken the line), and the main lane must end exactly
// at the split (same percentage basis as the fixed host width). The handle is
// hidden everywhere by default and only exists visually in horizontal.
describe('HORIZONTAL_STRIP_CSS split overlay + lane (2026-09-16)', () => {
  const blocks = HORIZONTAL_STRIP_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .filter((b) => b.trim().length > 0)

  test('secondary overlay list is transparent and drops the separator shadow', () => {
    const rule = blocks.find(
      (b) =>
        b.includes('data-pin-owner="secondary"') &&
        b.includes('> .sidebar-ux-tab-list') &&
        b.includes('background: transparent'),
    ) ?? ''
    expect(rule).toContain('data-strip-axis="horizontal"')
    expect(rule).toContain('box-shadow: none !important')
  })

  test('main lane pads the secondary-facing side up to the split var (inset-compensated)', () => {
    // The overlay edge is inset-anchored, so the lane padding adds both
    // safe-area insets to the var; the var fallback negates them, so an
    // absent var still collapses to the plain 8px gutter.
    const negativeInsets =
      'calc(-1 * (env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px)))'
    const startRule = blocks.find(
      (b) =>
        b.includes('data-pin-owner="main"') &&
        b.includes(
          `padding-left: max(8px, calc(env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px) + var(--sidebar-ux-hsplit, ${negativeInsets})))`,
        ),
    ) ?? ''
    expect(startRule).toContain('sidebar-ux-side-right')
    expect(startRule).toContain('env(safe-area-inset-left, 0px)')
    expect(startRule).toContain('env(safe-area-inset-right, 0px)')
    expect(startRule).toContain(`var(--sidebar-ux-hsplit, ${negativeInsets})`)
    expect(startRule).toContain('!important')
    const endRule = blocks.find(
      (b) =>
        b.includes('data-pin-owner="main"') &&
        b.includes(
          `padding-right: max(8px, calc(env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px) + var(--sidebar-ux-hsplit, ${negativeInsets})))`,
        ),
    ) ?? ''
    expect(endRule).toContain('sidebar-ux-side-left')
    expect(endRule).toContain('env(safe-area-inset-left, 0px)')
    expect(endRule).toContain('env(safe-area-inset-right, 0px)')
    expect(endRule).toContain(`var(--sidebar-ux-hsplit, ${negativeInsets})`)
  })

  // The lane rules own the split-facing padding, so they carry the same inert
  // 2-ID authority tier as the chat reserves (see the reserve describe above):
  // a TS strong rule (:where(base):not(#a):not(#b)) would otherwise beat the
  // lane !important at equal priority and break the DnD/click seam.
  test('lane rules carry the authority specificity tier', () => {
    const laneRules = blocks.filter(
      (b) =>
        b.includes('data-pin-owner="main"') &&
        b.includes('var(--sidebar-ux-hsplit, calc('),
    )
    expect(laneRules.length).toBeGreaterThanOrEqual(2)
    for (const rule of laneRules) {
      expect(rule).toContain(':not(#__theme_studio_authority_a__)')
      expect(rule).toContain(':not(#__theme_studio_authority_b__)')
    }
  })

  test('split handle is hidden by default and shown horizontal, side-anchored', () => {
    const hidden = blocks.find(
      (b) => b.includes('sidebar-ux-hsplit-handle') && b.includes('display: none'),
    ) ?? ''
    expect(hidden).toContain('data-pin-owner="secondary"')
    const shown = blocks.find(
      (b) => b.includes('sidebar-ux-hsplit-handle') && b.includes('display: block'),
    ) ?? ''
    expect(shown).toContain('data-strip-axis="horizontal"')
    const leftAnchor = blocks.find(
      (b) => b.includes('sidebar-ux-hsplit-handle') && b.includes('right: -6px'),
    ) ?? ''
    expect(leftAnchor).toContain('sidebar-ux-side-left')
    const rightAnchor = blocks.find(
      (b) => b.includes('sidebar-ux-hsplit-handle') && b.includes('left: -6px'),
    ) ?? ''
    expect(rightAnchor).toContain('sidebar-ux-side-right')
  })

  test('divider line uses the 1px border paint path (fractional-zoom visibility)', () => {
    // Live report 2026-09-16: a 1px background hairline antialiases to ~half
    // coverage at fractional browser zoom and washes out over light tab
    // buttons, while other 1px UI borders stay visible. The divider is a
    // zero-width pseudo with a 1px border-left, idle primary-020 and
    // primary-050 on hover/drag.
    const rule = blocks.find(
      (b) => b.includes('sidebar-ux-hsplit-handle::after') && b.includes('border-left: 1px solid'),
    ) ?? ''
    expect(rule).toContain('width: 0')
    expect(rule).toContain('background: transparent')
    expect(rule).toContain('border-left: 1px solid var(--lumiverse-primary-020)')
  })

  // 2026-09-17: the line is hidden at rest and revealed only near the
  // boundary. Reveal is JS proximity (tab-position), not :hover — a hover
  // zone wide enough for 100px would swallow tab clicks.
  test('divider is hidden at rest and fades via an opacity transition', () => {
    const rule = blocks.find(
      (b) => b.includes('sidebar-ux-hsplit-handle::after') && b.includes('border-left: 1px solid'),
    ) ?? ''
    expect(rule).toContain('opacity: 0')
    expect(rule).toContain('transition: opacity')
    expect(rule).toContain('pointer-events: none')
  })

  test('proximity (--near), hover, focus-visible and drag reveal the line', () => {
    const near = blocks.find(
      (b) => b.includes('sidebar-ux-hsplit-handle--near') && b.includes('opacity: 1'),
    ) ?? ''
    expect(near).toContain('data-strip-axis="horizontal"')
    const engaged = blocks.find(
      (b) => b.includes(':hover::after') && b.includes('opacity: 1'),
    ) ?? ''
    expect(engaged).toContain('sidebar-ux-hsplit-handle--active')
    expect(engaged).toContain(':focus-visible')
    expect(engaged).toContain('border-left-color: var(--lumiverse-primary-050')
  })
})

// 2026-09-17: pure proximity predicate behind the divider reveal. The runtime
// tracker feeds it the pointer position, the strip band (handle parent rect)
// and the boundary x (handle center); only finite geometry can reveal.
describe('shouldRevealSplitHandle (2026-09-17)', () => {
  const base = { stripTop: 0, stripBottom: 56, dividerX: 500 }

  test('reveal radius is 100px on both sides of the boundary', () => {
    expect(SPLIT_REVEAL_RADIUS_PX).toBe(100)
    expect(shouldRevealSplitHandle({ ...base, x: 400, y: 30 })).toBe(true)
    expect(shouldRevealSplitHandle({ ...base, x: 500, y: 30 })).toBe(true)
    expect(shouldRevealSplitHandle({ ...base, x: 600, y: 30 })).toBe(true)
    expect(shouldRevealSplitHandle({ ...base, x: 399, y: 30 })).toBe(false)
    expect(shouldRevealSplitHandle({ ...base, x: 601, y: 30 })).toBe(false)
  })

  test('outside the strip band is never near (both locations)', () => {
    expect(shouldRevealSplitHandle({ ...base, x: 500, y: -1 })).toBe(false)
    expect(shouldRevealSplitHandle({ ...base, x: 500, y: 57 })).toBe(false)
    expect(shouldRevealSplitHandle({ ...base, x: 450, y: 0 })).toBe(true)
    expect(shouldRevealSplitHandle({ ...base, x: 450, y: 55.5 })).toBe(true)
  })

  test('unknown geometry stays hidden', () => {
    expect(shouldRevealSplitHandle({ ...base, x: 500, y: 30, dividerX: null })).toBe(false)
    expect(shouldRevealSplitHandle({ ...base, x: 500, y: 30, dividerX: NaN })).toBe(false)
    expect(shouldRevealSplitHandle({ ...base, x: 500, y: 30, stripTop: NaN })).toBe(false)
    expect(shouldRevealSplitHandle({ ...base, x: NaN, y: 30 })).toBe(false)
  })
})

// L8: split drag release/cancel lifecycle. One `finish(persist)` closure sits
// behind pointerup, pointercancel, window blur and host teardown: a release
// persists the clamped live pct, every cancel path restores the pre-drag var
// and never writes settings, and teardown removes every listener it added.
describe('split drag release/cancel lifecycle (L8)', () => {
  function startDrag(): FakeEl {
    const handle = new FakeEl()
    handle.className = 'sidebar-ux-hsplit-handle'
    __startSplitDragForTest(handle as any)
    return handle
  }

  function moveTo(x: number): void {
    fireRecorded(docListeners, 'pointermove', { clientX: x, clientY: 28 })
  }

  beforeEach(() => {
    loc = 'top'
    presence = true
    secondEnabled = true
    shellLive = true
    secondaryList = freshList()
    side = 'right'
    mobile = false
    splitFraction = 0.3
    settingsPatches.length = 0
    docListeners.length = 0
    winListeners.length = 0
    __resetPinStateForTest()
    document.documentElement.style.removeProperty('--sidebar-ux-hsplit')
  })

  test('release persists the clamped live pct and releases drag ownership', () => {
    syncHorizontalSplit()
    const handle = startDrag()
    expect(docListeners.map((l) => l.type)).toEqual(['pointermove', 'pointerup', 'pointercancel'])
    expect(winListeners.map((l) => l.type)).toEqual(['blur'])
    moveTo(700)
    expect(getHorizontalSplitVar()).toBe('70%')
    // Out-of-domain moves clamp live (M3 domain), so the persisted value is
    // the clamped pct and never snaps on the next reconcile.
    moveTo(9900)
    expect(getHorizontalSplitVar()).toBe('90%')
    __finishSplitDragForTest(true)
    expect(settingsPatches).toEqual([{ horizontalSplit: 0.9 }])
    const pct = (settingsPatches[0]!.horizontalSplit as number) * 100
    expect(pct).toBeGreaterThanOrEqual(10)
    expect(pct).toBeLessThanOrEqual(90)
    expect(docListeners.length).toBe(0)
    expect(winListeners.length).toBe(0)
    expect(handle.classList.contains('sidebar-ux-hsplit-handle--active')).toBe(false)
    // Ownership released: a reconcile writes settings again.
    splitFraction = 0.4
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('40%')
  })

  test('cancel restores the pre-drag value without persisting', () => {
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('30%')
    startDrag()
    moveTo(700)
    expect(getHorizontalSplitVar()).toBe('70%')
    __finishSplitDragForTest(false)
    expect(settingsPatches.length).toBe(0)
    expect(getHorizontalSplitVar()).toBe('30%')
    expect(docListeners.length).toBe(0)
    expect(winListeners.length).toBe(0)
    // Ownership released: a reconcile writes settings again.
    splitFraction = 0.4
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('40%')
  })

  test('window blur cancels the drag and restores the pre-drag value', () => {
    syncHorizontalSplit()
    startDrag()
    moveTo(700)
    expect(getHorizontalSplitVar()).toBe('70%')
    fireRecorded(winListeners, 'blur', {})
    expect(settingsPatches.length).toBe(0)
    expect(getHorizontalSplitVar()).toBe('30%')
    expect(docListeners.length).toBe(0)
    expect(winListeners.length).toBe(0)
  })

  test('teardown mid-drag removes listeners, restores the var, clears the flag', () => {
    syncHorizontalSplit()
    const handle = startDrag()
    moveTo(700)
    expect(docListeners.length).toBe(3)
    expect(winListeners.length).toBe(1)
    __resetPinStateForTest()
    expect(docListeners.length).toBe(0)
    expect(winListeners.length).toBe(0)
    expect(getHorizontalSplitVar()).toBe('30%')
    expect(handle.classList.contains('sidebar-ux-hsplit-handle--active')).toBe(false)
    // Flag released: a reconcile writes settings again.
    splitFraction = 0.4
    syncHorizontalSplit()
    expect(getHorizontalSplitVar()).toBe('40%')
  })
})
