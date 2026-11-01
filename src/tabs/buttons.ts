// Main- and secondary-sidebar tab button management.
//
// - hideMainTabButton / showMainTabButton: toggle the main sidebar button's
//   visibility (when a tab moves to the secondary, we hide its main entry;
//   when it moves back, we show it).
// - findMainTabButton: id-based match via data-tab-id, with a title-match
//   fallback for the brief pre-tag window. The id-based match is the
//   canonical lookup; the title-fallback is the v1.3.0 design intent and
//   should be deleted once the tagger is unconditionally run (deferred
//   per the plan's startTagObserver open question).
// - addSecondaryTabButton / removeSecondaryTabButton / updateDrawerTabVisibility
//   / showSecondaryTab: secondary sidebar's per-tab buttons and visibility.
// - reorderSecondaryTabButtons / applyHiddenTabIdsToSecondary: configure-tabs
//   commit helpers.
// - deriveShortName: short name adapter matching Lumiverse's logic.
import { getMainSidebar } from '../dom/lumiverse'
import { getHostDrawerSettings } from '../dom/host-settings'
import { getDrawerTabs } from '../store'
import { dlog, dwarn, isDebug } from '../debug/log'
import { isShowTabLabels } from '../sidebar/drawer-sync'
import {
  closeSecondarySidebar,
  getSecondaryTabList,
  getSecondaryWrapper,
  isSecondarySidebarOpen,
  openSecondarySidebar,
  PUZZLE_ICON_SVG,
} from '../sidebar/secondary'
import { getSettings } from '../settings/state'
import { currentLifecycleGeneration, isLifecycleCurrent } from '../lifecycle/instance'
import {
  isHideDrawerOpenCloseButtonsEnabled,
  isHorizontalStrip,
  isOsModeEnabled,
  isTaskbarModeEnabled,
} from '../settings/state'
import { getActiveSecondaryTabId, getTabAssignments, setActiveSecondaryTabId, getTabSidebar } from '../tabs/assignment'
import { getModel, getHost } from '../recon/dispatch'
import { showAssignmentMenu } from './tab-context-menu'
import { bindHostDrawerTabWarmup, preloadHostDrawerTab } from './host-preload'
import { isTabIdHidden } from '../persist/tab-id-heal'
import { appendSecondaryTabNode } from './secondary-start-dock'
import {
  getCanvasHiddenTabIds,
  mergeHiddenTabIdLists,
} from './canvas-hidden'
import { isGhostPresentationPending } from './ghost-presentation'

// Test seams for hideMainTabButton / showMainTabButton — allows tests to override the real implementations
let _hideMainTabButtonOverride: ((tabId: string) => void) | null = null
let _showMainTabButtonOverride: ((tabId: string) => void) | null = null
export function __setHideMainTabButtonForTest(fn: typeof _hideMainTabButtonOverride): void {
  _hideMainTabButtonOverride = fn
}
export function __setShowMainTabButtonForTest(fn: typeof _showMainTabButtonOverride): void {
  _showMainTabButtonOverride = fn
}

// Diagnostic noise guard: log each title-fallback id resolution once per
// title (the fallback path runs every drag frame for extension mirror
// buttons without data-tab-id).
const _buttonTabIdLogged = new Set<string>()

export function hideMainTabButton(tabId: string): void {
  if (_hideMainTabButtonOverride) { _hideMainTabButtonOverride(tabId); return }
  const btn = findMainTabButton(tabId)
  if (btn) (btn as HTMLElement).style.display = 'none'
}

export function showMainTabButton(tabId: string): void {
  if (_showMainTabButtonOverride) { _showMainTabButtonOverride(tabId); return }
  const btn = findMainTabButton(tabId)
  if (btn) (btn as HTMLElement).style.display = ''
}

/**
 * S5 vanilla seam: clear Canvas's inline `display:none` from EVERY host main
 * tab button. Both inline-hide writers are Canvas-owned — secondary-assignment
 * hides (hideMainTabButton from assign/unassign flows) and canvas-hidden
 * hides (applyHiddenTabIdsToHostMain) — so on extension disable the vanilla
 * host drawer must show all of them again. No other production path inline-
 * hides host main tab buttons (§6 teardown checklist "showMainTabButton all").
 */
export function showAllMainTabButtons(): void {
  const sidebar = getMainSidebar()
  if (!sidebar) return
  const buttons = Array.from(
    sidebar.querySelectorAll('button[data-tab-id]'),
  ) as HTMLElement[]
  for (const btn of buttons) {
    if (btn.style.display === 'none') btn.style.display = ''
  }
}

export function findMainTabButton(tabId: string): Element | null {
  const sidebar = getMainSidebar()
  if (!sidebar) {
    dwarn('findMainTabButton: no sidebar found')
    return null
  }

  // Fast path: id-based match via data-tab-id (set by tagMainSidebarButtons).
  // This is the canonical match — stable across title changes, translations,
  // and version-suffix drift. Skips the store lookup entirely.
  const byId = sidebar.querySelector(`button[data-tab-id="${cssEscape(tabId)}"]`)
  if (byId) return byId

  // LumiScript interference fallback: direct title-based lookup. When the
  // store is broken (returns only LumiScript's dock panel), tagMainSidebarButtons
  // can't tag extension tab buttons with data-tab-id, and the store-based
  // title lookup also fails. But Canvas's context-menu falls back to setting
  // tabId = title when matchedTab is null, so for extension tabs the
  // right-clicked button's title literally matches the tabId we're looking up.
  const byTitle = sidebar.querySelector(`button[title="${cssEscape(tabId)}"]`)
  if (byTitle) {
    // Backfill data-tab-id so future lookups hit the fast path. Use the
    // tabId-as-title as a stable id for this session (we don't know the
    // real id since the store is broken).
    //
    // BUT never OVERWRITE an existing id: the tagger's composite spindle
    // id is canonical, and clobbering it with a title-as-id re-classifies
    // the tab as built-in/unknown — the misclassification that makes the
    // boot restore fail for extension tabs ("drag an extension tab to
    // another drawer → it doesn't move in the main UI / activation lands
    // on the drawer it was moved from").
    if (!byTitle.getAttribute('data-tab-id')) {
      byTitle.setAttribute('data-tab-id', tabId)
    }
    return byTitle
  }

  // Fallback: title-based match via the store. Used only when the button
  // hasn't been tagged yet (very brief window after mount) or when a stale
  // tabId is being looked up.
  const tabs = getDrawerTabs()
  const tab = tabs.find(t => t.id === tabId)
  if (!tab) {
    dwarn(`findMainTabButton: no tab in store for id="${tabId}", known tabs=`, tabs.map(t => ({ id: t.id, title: t.title })))
    return null
  }

  const buttons = sidebar.querySelectorAll('button[title]')
  for (const btn of buttons) {
    if (btn.getAttribute('title') === tab.title) {
      // Backfill data-tab-id so future lookups hit the fast path.
      btn.setAttribute('data-tab-id', tab.id)
      return btn
    }
  }
  dwarn(`findMainTabButton: no button for id="${tabId}" (title="${tab.title}") found among ${buttons.length} buttons`)
  return null
}

/**
 * Escape a string for safe inclusion inside a CSS attribute selector value.
 * CSS.escape() exists in all modern browsers but the type isn't always
 * available in TS lib.dom depending on target. This is a minimal escape for
 * the characters that can actually appear in our tabIds.
 */
/** Flat, console-export-safe inventory. Collapsed object logs hide duplicates. */
export function logTabButtonCensus(tag: string, opts?: { always?: boolean }): void {
  if (!isDebug() || typeof document === 'undefined') return
  const nodes = Array.from(document.querySelectorAll('button[data-tab-id], button[data-mirror-key]')) as HTMLElement[]
  const rows: string[] = []
  const counts = new Map<string, number>()
  for (const btn of nodes) {
    const id = btn.getAttribute('data-tab-id') || btn.getAttribute('data-mirror-key') || '?'
    let display = btn.style.display
    try {
      if (!display && typeof getComputedStyle === 'function') display = getComputedStyle(btn).display
    } catch { /* non-DOM test */ }
    const visible = display !== 'none' && btn.getAttribute('aria-hidden') !== 'true' && !btn.hasAttribute('data-canvas-folder-member')
    if (!visible) continue
    counts.set(id, (counts.get(id) ?? 0) + 1)
    const parent = btn.parentElement
    const parentName = (parent?.className?.toString() || parent?.id || '?').replace(/\s+/g, '.').slice(0, 48)
    rows.push([
      id,
      `mirror=${btn.classList.contains('sidebar-ux-main-tab-mirror-btn')}`,
      `key=${btn.getAttribute('data-mirror-key') ?? ''}`,
      `org=${btn.getAttribute('data-canvas-organization') ?? ''}`,
      `parent=${parentName}`,
    ].join('|'))
  }
  const dups = [...counts.entries()].filter(([, count]) => count > 1)
  if (!dups.length && !opts?.always) return
  dlog(`[tab-census] ${tag} visible=${rows.length} dups=${dups.map(([id, count]) => `${id}x${count}`).join(',') || 'none'}`)
  if (!dups.length) return
  const ids = new Set(dups.map(([id]) => id))
  dlog(`[tab-census] ${tag} ${rows.filter(row => ids.has(row.split('|')[0] ?? '')).join(' || ')}`)
}

export function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value)
  }
  return value.replace(/(["\\])/g, '\\$1')
}

/**
 * Heuristic: does this sidebar button represent the Lumiverse Settings tab?
 * Used to exclude the Settings tab from fallback-button picks in
 * tearDownSecondarySidebar — clicking the Settings tab when the only
 * extension tab is being moved opens the Settings panel and leaves a
 * ghost panel in the main sidebar.
 *
 * The predicate is intentionally multi-pronged because Lumiverse's CSS
 * class names are module-hashed in production builds and the Settings
 * tab's human-readable identifier may move between aria-label, title,
 * and className across versions:
 *
 *   - className includes `tabBtnSettings`  (CSS-module prefix convention,
 *     mirrors the `tabBtnExtension` we already filter on)
 *   - aria-label / title contains "settings" or "preferences"
 *     (case-insensitive; covers i18n where the human label differs but
 *     a substring like "Settings" still appears)
 *
 * If Lumiverse renames the tab in a way none of these match, the worst
 * case is the original bug regresses — never worse than the pre-fix
 * behavior. Update the predicate if that happens.
 */
export function isSettingsButton(btn: HTMLElement): boolean {
  const cls = (btn.className || '').toString()
  if (cls.includes('tabBtnSettings')) return true
  const aria = (btn.getAttribute('aria-label') || '').toLowerCase()
  const title = (btn.getAttribute('title') || '').toLowerCase()
  if (aria.includes('settings') || aria.includes('preferences')) return true
  if (title.includes('settings') || title.includes('preferences')) return true
  return false
}

/**
 * Resolve a tab button's live tab id from any surface (host button,
 * main-mirror button, secondary button).
 *
 * Built-in buttons (host React + their mirror copies) carry `data-tab-id`
 * (bare id). Extension-tab buttons may LACK it: the host React renderer sets
 * `data-tab-id` only on built-ins (ViewportDrawer.tsx), Canvas's tagger
 * (chat/tag-buttons.ts) can miss buttons (broken-store / LumiScript
 * interference), and the main mirror only copies the attribute when the host
 * twin has it — so extension mirror buttons often carry only `title`.
 *
 * Fallbacks (same identity the tagger and findMainTabButton use):
 *   1. `data-tab-id`, when present.
 *   2. Store title-match → the store's live id.
 *   3. The title itself — the context-menu convention when the store is
 *      unavailable (tabId = title).
 *
 * Every surface then agrees on one id, so live-order reads, DnD hit-test
 * exclusion, and commit resolution treat extension tabs identically to
 * built-ins.
 */
export function buttonTabId(btn: HTMLElement): string | null {
  const existing = btn.getAttribute('data-tab-id')
  if (existing) return existing
  const title = btn.getAttribute('title') || btn.getAttribute('aria-label') || ''
  if (!title) return null
  const tabs = getDrawerTabs()
  if (tabs && tabs.length > 0) {
    const tab = tabs.find((t) => t.title === title)
    if (tab) {
      if (!_buttonTabIdLogged.has(title)) {
        _buttonTabIdLogged.add(title)
        dlog('[buttonTabId] title fallback → store id', {
          title,
          id: tab.id,
          kind: tab.extensionId ? 'extension' : 'builtin',
        })
      }
      return tab.id
    }
  }
  if (!_buttonTabIdLogged.has(title)) {
    _buttonTabIdLogged.add(title)
    dlog('[buttonTabId] title fallback → title-as-id (no store match)', {
      title,
      storeTabs: (tabs || []).map((t) => t.title),
    })
  }
  return title
}

/**
 * Pick a safe built-in (non-extension, non-settings) button to click when
 * we need to swap the main drawer's active tab away from a tab we're
 * about to move or remove. Returns the first such button, or null if
 * none is visible.
 *
 * "Safe" means: not an extension tab (we don't want to click another
 * extension tab and trigger a different state change) AND not the
 * Settings tab (clicking Settings opens the Settings panel and leaves
 * a ghost panel behind).
 *
 * Used by:
 *   - sidebar/secondary.tsx tearDownSecondarySidebar  (the
 *     fallback when the secondary sidebar is torn down with an
 *     active secondary tab)
 */
export function findSafeFallbackButton(sidebar: HTMLElement): HTMLElement | null {
  const allButtons = Array.from(
    sidebar.querySelectorAll('button[class*="tabBtn"]'),
  ) as HTMLElement[]
  return (
    allButtons.find(
      (b) =>
        b.style.display !== 'none' &&
        b.className.includes('tabBtn') &&
        !b.className.includes('tabBtnExtension') &&
        !isSettingsButton(b),
    ) ?? null
  )
}


// Derive shortName matching Lumiverse's adaptExtensionTabs logic.
export function deriveShortName(title: string, shortName?: string): string {
  if (shortName) return shortName
  return title.length > 8 ? title.slice(0, 7) + '…' : title
}

/**
 * Read the short name from a main sidebar button's label span.
 * The main drawer renders a <span> with class containing "tabLabel"
 * inside each tab button (ViewportDrawer.tsx:236). Returns undefined
 * if no label is found (e.g., showTabLabels is off, or button not found).
 */
export function readMainButtonShortName(mainBtn: Element | null): string | undefined {
  if (!mainBtn) return undefined
  const label = mainBtn.querySelector('span[class*="tabLabel"]') as HTMLElement | null
  if (label && label.textContent) return label.textContent.trim()
  return undefined
}

interface SecondaryTabDescriptor {
  id: string
  title: string
  shortName?: string
  iconSvg?: string
  iconUrl?: string
  root: HTMLElement
  /**
   * Model TabKey the button was created for ('ext:foo/Bar', 'builtin:x').
   * Stamped as `data-canvas-facade-key` so the ghost-tab sweeper (LUMI-29)
   * can find a Canvas-owned button after its key left the model — a dead
   * extension's liveId no longer resolves, so id-based lookup cannot find it.
   */
  facadeKey?: string
}

/**
 * True when `el` is a real Canvas secondary tab button.
 * Mid-drag live DnD can park a main-mirror button (same data-tab-id) in the
 * secondary list; those must not count as "already has button" or block create.
 */
function isOwnedSecondaryTabButton(el: Element): boolean {
  const h = el as HTMLElement
  if (h.classList?.contains?.('sidebar-ux-main-tab-mirror-btn')) return false
  if (typeof h.closest === 'function' && h.closest('.sidebar-ux-main-tab-list-mirror')) {
    return false
  }
  return true
}

export function addSecondaryTabButton(tab: SecondaryTabDescriptor): void {
  // Use getSecondaryTabList() so this works when taskbarMode has
  // reparented the list onto the body-level pin host (outside the wrapper).
  const tabList = getSecondaryTabList()
  if (!tabList) return
  const _bareId = tab.id.includes(':')
    ? (tab.id.replace(/:\d+$/, '').split(':').pop() ?? tab.id)
    : tab.id
  // Collect every node with this tab id (may include mid-drag mirror orphans).
  const idSels = [`[data-tab-id="${CSS.escape(tab.id)}"]`]
  if (_bareId !== tab.id) {
    idSels.push(`[data-tab-id="${CSS.escape(_bareId)}"]`)
  }
  const seen = new Set<Element>()
  let hasRealSecondary = false
  // Live DnD parks a main-mirror button in this list; replace it in-place so
  // siblings do not collapse then re-expand when the real secondary btn lands.
  let insertBefore: ChildNode | null = null
  for (const sel of idSels) {
    for (const el of Array.from(tabList.querySelectorAll(sel))) {
      if (seen.has(el)) continue
      seen.add(el)
      if (isOwnedSecondaryTabButton(el)) {
        hasRealSecondary = true
      } else {
        // Foreign node (e.g. mirror btn parked mid-drag) — remember slot,
        // then remove so we can create a proper secondary control there.
        if (insertBefore == null) insertBefore = el.nextSibling
        el.remove()
      }
    }
  }
  if (hasRealSecondary) return
  const showLabels = isShowTabLabels()
  dlog(`addSecondaryTabButton: id=${tab.id} title="${tab.title}" iconSvg=${!!tab.iconSvg} iconUrl=${!!tab.iconUrl} shortName="${tab.shortName}" showLabels=${showLabels}`)

  const btn = document.createElement('button')
  btn.setAttribute('data-tab-id', tab.id)
  btn.setAttribute('title', tab.title)
  if (showLabels) btn.classList.add('sidebar-ux-tab-labeled')
  // LUMI-29: freeze the model TabKey on the button. Explicit overrides win;
  // otherwise resolve once from the live inventory (buttons are created while
  // the tab is alive, so the frozen key resolves here).
  const facadeKey = tab.facadeKey ?? getHost()?.findKey(tab.id) ?? null
  if (facadeKey) btn.setAttribute('data-canvas-facade-key', facadeKey)
  btn.style.cssText = `
    width: 100%;
    height: ${showLabels ? '56px' : '48px'};
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    border: none;
    cursor: pointer;
    transition: all 0.2s ease;
  `
  if (facadeKey && isGhostPresentationPending(facadeKey)) {
    btn.setAttribute('data-canvas-ghost-pending', 'true')
  }

  // Render icon from store data (matches ViewportDrawer.tsx rendering)
  const iconWrap = document.createElement('span')
  if (tab.iconSvg) {
    iconWrap.innerHTML = tab.iconSvg
  } else if (tab.iconUrl) {
    const img = document.createElement('img')
    img.src = tab.iconUrl
    img.alt = ''
    img.width = 20
    img.height = 20
    img.style.borderRadius = '2px'
    iconWrap.appendChild(img)
  } else {
    iconWrap.innerHTML = PUZZLE_ICON_SVG
    iconWrap.querySelector('svg')?.classList.add('canvas-puzzle')
  }
  btn.appendChild(iconWrap)

  // Render label (visibility matches host showTabLabels; host unmounts the
  // span when off — we keep the node and collapse via display/opacity so
  // syncSecondaryTabLabels can toggle without recreating buttons).
  const labelSpan = document.createElement('span')
  labelSpan.className = 'sidebar-ux-tab-label'
  labelSpan.textContent = deriveShortName(tab.title, tab.shortName)
  labelSpan.style.cssText = showLabels
    ? `opacity:1;height:auto;margin-top:1px;transition:opacity 0.2s ease, height 0.2s ease, margin 0.2s ease`
    : `display:none;visibility:hidden;opacity:0;height:0;min-height:0;margin-top:0;transition:opacity 0.2s ease, height 0.2s ease, margin 0.2s ease`
  btn.appendChild(labelSpan)

  bindHostDrawerTabWarmup(btn)
  btn.addEventListener('click', () => {
    // Same-tick backstop for touch and keyboard. Pointerdown on this button
    // is the head start that keeps DrawerPanelLoading from painting.
    preloadHostDrawerTab(tab.id)
    if (getModel()?.folderBrowser?.secondary) {
      const key = getHost()?.findKey(tab.id)
      if (key) void import('./folder-ui').then(m => m.launchFolderChild(key, 'secondary'))
      return
    }
    // OS mode (D4/D19, spec §4.3): every strip click is a window-state
    // toggle — model-derived displayed predicate (minimize) or open/restore
    // (auto-opens a closed drawer, converges tracked + model active, clicks
    // the content active). Runs on mobile too: tab-tap minimize parity with
    // the header "–" and desktop (the non-OS mobile no-toggle-close guard
    // below is a separate rule). The tracked active deliberately survives an
    // OS minimize as reopen memory, so it must NOT be the predicate here.
    // Lazy-import avoids the load-order cycle (this module ← os/panel-chrome
    // ← os/actions ← dispatch).
    if (isOsModeEnabled()) {
      void import('../os/actions').then((m) => m.toggleWindowByLiveId(tab.id, 'secondary'))
      return
    }
    if (isSecondarySidebarOpen()) {
      if (getActiveSecondaryTabId() === tab.id) {
        // Non-OS toggle-close parity: desktop always closes. Mobile keeps the
        // S6 no-op (full-bleed drawer; the rightmost tab overlaps the opposite
        // handle — live report 2026-09-12) EXCEPT in effective taskbar mode:
        // the pinned strip keeps the drawer reopenable, and the user asked for
        // tap-close parity there (2026-09-15, both strips).
        if (!_isMobileViewport() || isTaskbarModeEnabled()) closeSecondarySidebar()
      } else {
        // Persistence of the activation is handled inside showSecondaryTab →
        // setActiveSecondaryTabId (the unified tracked-active choke point).
        showSecondaryTab(tab.id)
      }
    } else {
      openSecondarySidebar()
      showSecondaryTab(tab.id)
    }
  })
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    e.stopPropagation()
    showAssignmentMenu(e.clientX, e.clientY, tab.id, tab.title, btn)
  })

  // Configure hide: merge host + Canvas-owned lists. Host DB often never
  // persisted builtins; layout.hiddenTabIds is the durable copy. finishRestore
  // also re-syncs, but mid-restore assigns land before that pass.
  const effectiveHidden = mergeHiddenTabIdLists(
    getHostDrawerSettings()?.hiddenTabIds,
    getCanvasHiddenTabIds(),
  )
  if (effectiveHidden.length > 0) {
    const liveOnStrip: string[] = []
    for (const el of Array.from(
      tabList.querySelectorAll('button[data-tab-id]'),
    ) as HTMLElement[]) {
      const tid = el.getAttribute('data-tab-id')
      if (tid) liveOnStrip.push(tid)
    }
    liveOnStrip.push(tab.id)
    if (isTabIdHidden(tab.id, effectiveHidden, liveOnStrip)) {
      btn.style.display = 'none'
    }
  }

  if (insertBefore && insertBefore.parentNode === tabList) {
    tabList.insertBefore(btn, insertBefore)
  } else {
    appendSecondaryTabNode(tabList, btn)
  }
  // Taskbar pin tracks secondary assignment count — re-evaluate after first tab.
  void import('../sidebar/tab-position').then((m) => m.reconcileTabListPin())
}

export function removeSecondaryTabButton(tabId: string): void {
  // Prefer the tab list (works pinned or unpinned). Fall back to wrapper
  // for any stray buttons that might still live under the drawer chrome.
  const sel = `[data-tab-id="${cssEscape(tabId)}"]`
  const btn =
    getSecondaryTabList()?.querySelector(sel) ??
    getSecondaryWrapper()?.querySelector(sel)
  btn?.remove()
  // Organization drag parks the secondary button in the main strip before
  // unassign looks here. Leave it and the next mirror render draws a second
  // visible copy beside it. Mirror buttons stay; they are the real strip.
  if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
    for (const el of Array.from(document.querySelectorAll(`.sidebar-ux-tab-list-main ${sel}`))) {
      if ((el as HTMLElement).classList?.contains?.('sidebar-ux-main-tab-mirror-btn')) continue
      el.remove()
    }
  }
  // Last tab removed: unpin empty secondary strip under taskbar mode.
  void import('../sidebar/tab-position').then((m) => m.reconcileTabListPin())
}

/**
 * Reorder secondary tab buttons to match the given id order.
 * Uses DOM appendChild (which moves existing nodes) — creates nothing if
 * a button for an id is missing. This is a separate path from
 * addSecondaryTabButton; the alreadyHasButton guard in that function does
 * NOT block this reorder.
 */

/**
 * Nearest VISIBLE secondary tab button to the moved tab (above, else
 * below). Used for the secondary neighbor handoff when
 * the second drawer's ACTIVE tab is moved out (right-click / DnD /
 * Configure): the replacement must be activated in the drawer, not the
 * stale model active. Skips display:none buttons and Settings chrome.
 * Must be called while the moved tab's button is still in the list.
 */
export function findNeighborSecondaryButtonFor(tabId: string): HTMLElement | null {
  const tabList = getSecondaryTabList()
  if (!tabList) return null
  const buttons = Array.from(
    tabList.querySelectorAll('button[data-tab-id]'),
  ) as HTMLElement[]
  const idx = buttons.findIndex(b => b.getAttribute('data-tab-id') === tabId)
  if (idx === -1) return null
  for (let i = idx - 1; i >= 0; i--) {
    if (isSettingsButton(buttons[i]!)) continue
    if (buttons[i]!.style?.display === 'none') continue
    return buttons[i]!
  }
  for (let i = idx + 1; i < buttons.length; i++) {
    if (isSettingsButton(buttons[i]!)) continue
    if (buttons[i]!.style?.display === 'none') continue
    return buttons[i]!
  }
  return null
}

export function secondaryTabButtonsReady(ids: string[]): boolean {
  const tabList = getSecondaryTabList()
  if (!tabList) return false
  for (const id of ids) {
    if (!tabList.querySelector(`[data-tab-id="${CSS.escape(id)}"]`)) {
      return false
    }
  }
  return true
}

export function reorderSecondaryTabButtons(ids: string[]): void {
  const tabList = getSecondaryTabList()
  if (!tabList) return
  const desired = ids.filter(id => tabList.querySelector(
    `[data-tab-id="${CSS.escape(id)}"]`,
  ))
  const current = Array.from(tabList.querySelectorAll('[data-tab-id]'))
    .map(btn => btn.getAttribute('data-tab-id'))

  // Avoid appendChild when already converged. Even appending a node to its
  // current position emits a childList mutation and can re-enter reconcile.
  if (desired.length === current.length && desired.every((id, i) => id === current[i])) return

  for (const id of desired) {
    const btn = tabList.querySelector(`[data-tab-id="${CSS.escape(id)}"]`) as HTMLElement | null
    if (btn) {
      // appendSecondaryTabNode moves an existing node to the end of the tab
      // order (before the Start dock). Iterating ids in order yields the
      // desired sequence.
      appendSecondaryTabNode(tabList, btn)
    }
  }
}

/**
 * Reorder main-mirror primary strip buttons to match the given id order.
 * Targets `.sidebar-ux-tab-list-main` only (Settings stays in bottom dock).
 * Missing ids are skipped. Used by owned Configure commits so primary reorder
 * sticks even when host React has not yet re-rendered host button order.
 * Buttons are matched via buttonTabId so untagged extension mirror buttons
 * (no data-tab-id) also move to their model slot — otherwise setOrder can
 * never converge and the reconcile fires it forever (SAVE_LAYOUT cascade).
 */
/**
 * Reorder host React main tab-list buttons to match the given id order.
 * Targets the host `.tabList` under `.tabListWrap` (not Settings bottom).
 * S2: this is the ONLY order convergence write left — it reorders the
 * CSS-hidden host buttons so the observed world (drawer-observer reads
 * host DOM order) follows the model without a drawerSettings.tabOrder
 * patch. The mirror strip is rendered from the model (flat renderer).
 * Buttons are matched via buttonTabId.
 */
export function reorderHostMainTabButtons(ids: string[]): void {
  const sidebar = getMainSidebar()
  if (!sidebar) return
  // Prefer the scrollable tab list (sibling of sidebarBottom), not the wrap.
  const tabList =
    (sidebar.querySelector(
      '[class*="tabListWrap"] > [class*="tabList"]',
    ) as HTMLElement | null) ||
    (sidebar.querySelector('[class*="tabList"]') as HTMLElement | null)
  if (!tabList) return
  for (const id of ids) {
    const btn = Array.from(
      tabList.querySelectorAll(':scope > button'),
    ).find((b) => buttonTabId(b as HTMLElement) === id) as HTMLElement | null
    if (btn && btn.parentElement === tabList) {
      tabList.appendChild(btn)
    }
  }
}

/**
 * Apply the hidden set to secondary tab buttons.
 * Buttons whose data-tab-id is in hiddenIds get `display: none`;
 * those not in the set (but still assigned and present) are shown.
 */
export function applyHiddenTabIdsToSecondary(hiddenIds: ReadonlySet<string>): void {
  const tabList = getSecondaryTabList()
  if (!tabList) return
  const buttons = Array.from(
    tabList.querySelectorAll('button[data-tab-id]'),
  ) as HTMLElement[]
  const liveIds = buttons
    .map((b) => b.getAttribute('data-tab-id') || '')
    .filter(Boolean)
  for (const btn of buttons) {
    const tid = btn.getAttribute('data-tab-id') || ''
    // Pair against the full strip so multi-instance siblings are not all hidden.
    // OS mode (D3): the CALLER merges the model's closed set (resolved to
    // live ids) into `hiddenIds` — see os/panel-chrome.refreshOsVisibility —
    // so closed strip buttons hide through the same path.
    if (isTabIdHidden(tid, hiddenIds, liveIds)) {
      btn.style.display = 'none'
    } else {
      btn.style.display = ''
    }
  }
}

/**
 * Apply the hidden set to main-mirror tab buttons.
 * Uses getMainMirrorTabList from the mirror module.
 */
export function applyHiddenTabIdsToMirror(hiddenIds: ReadonlySet<string>): void {
  // Lazy-import to avoid circular dependency at module level.
  // LUMI-21: capture the arming generation — a continuation resolving after
  // teardown (extension disable) must not re-hide the restored strips.
  const armedGeneration = currentLifecycleGeneration()
  void import('../sidebar/main-mirror-drawer').then((m) => {
    if (!isLifecycleCurrent(armedGeneration)) return
    const list = m.getMainMirrorTabList()
    if (!list) return
    const buttons = Array.from(
      list.querySelectorAll('button[data-tab-id]'),
    ) as HTMLElement[]
    const liveIds = buttons
      .map((b) => b.getAttribute('data-tab-id') || '')
      .filter(Boolean)
    for (const btn of buttons) {
      const tid = btn.getAttribute('data-tab-id') || ''
      // S2: buttons carrying data-mirror-key belong to the flat renderer —
      // its hidden state is model-owned; a canvas-heal apply must not
      // clobber it.
      if (btn.hasAttribute('data-mirror-key')) continue
      if (isTabIdHidden(tid, hiddenIds, liveIds)) {
        btn.style.display = 'none'
      } else {
        btn.style.display = ''
      }
    }
  })
}

/**
 * Apply the hidden set to the HOST MAIN drawer's tab buttons directly.
 *
 * The main-mirror strip only exists in taskbar mode. When taskbar mode and
 * "move tab controls to outer edge" are OFF, the visible MAIN drawer is the
 * host's own React drawer — its tab buttons only react to host
 * `drawerSettings.hiddenTabIds`, and the fiber setSetting bridge is
 * frequently NO-GO in the live runtime (documented since 2026-06). Without
 * a direct DOM apply here, Configure Tabs hide/unhide is a visual no-op for
 * the MAIN drawer (same bug class as the 2026-08-17 mirror fix, but for the
 * host drawer surface). Restores the pre-owned-model commit's direct DOM
 * apply, idempotent, works under GO and NO-GO.
 *
 * Skipped while the main-mirror is mounted (taskbar mode): the mirror is
 * the visible surface there and applyHiddenTabIdsToMirror already covers
 * it. Mirrors the mirror/secondary applicators' suffix-pairing semantics.
 */
export function applyHiddenTabIdsToHostMain(hiddenIds: ReadonlySet<string>): void {
  // Lazy-import to avoid circular dependency at module level.
  // LUMI-21: capture the arming generation — a continuation resolving after
  // teardown must not re-hide the restored vanilla host strip (AC1).
  const armedGeneration = currentLifecycleGeneration()
  void import('../sidebar/main-mirror-drawer').then((m) => {
    if (!isLifecycleCurrent(armedGeneration)) return
    // Taskbar mode: the mirror strip is the visible main surface; the
    // mirror applicator covers it. Only the host drawer (non-taskbar) needs
    // this direct apply.
    if (m.getMainMirrorTabList()) return
    const sidebar = getMainSidebar()
    if (!sidebar) return
    // Prefer the scrollable tab list (same resolution as
    // reorderHostMainTabButtons) so hidden host buttons match the visible
    // MAIN drawer strip, not the wrap or chrome.
    const tabList =
      (sidebar.querySelector(
        '[class*="tabListWrap"] > [class*="tabList"]',
      ) as HTMLElement | null) ||
      (sidebar.querySelector('[class*="tabList"]') as HTMLElement | null)
    if (!tabList) return
    const buttons = Array.from(
      tabList.querySelectorAll('button[data-tab-id]'),
    ) as HTMLElement[]
    const liveIds = buttons
      .map((b) => b.getAttribute('data-tab-id') || '')
      .filter(Boolean)
    for (const btn of buttons) {
      const tid = btn.getAttribute('data-tab-id') || ''
      // Never re-show a secondary-assigned tab's host button: it is hidden
      // (display:none) because the tab lives in the SECONDARY drawer, not
      // because it is hidden. The effective union carries BOTH sides' hides,
      // so without this guard a dual-mode unhide would make a moved-away tab
      // pop back into the MAIN drawer.
      let assignedSide: 'primary' | 'secondary' | null = null
      try { assignedSide = getTabSidebar(tid) } catch { assignedSide = null }
      if (assignedSide === 'secondary') continue
      // Pair against the full strip so multi-instance siblings are not all hidden.
      if (isTabIdHidden(tid, hiddenIds, liveIds)) {
        btn.style.display = 'none'
      } else {
        btn.style.display = ''
      }
    }
  })
}

// Local wrapper to avoid a static import cycle with sidebar/mobile-exclusion
// (mobile-exclusion → secondary → buttons → mobile-exclusion).
function _isMobileViewport(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(max-width: 600px)').matches
}

/**
 * Update the secondary drawer's edge toggle button visibility.
 *
 * Desktop logic:
 *   - If hideDrawerOpenCloseButtons is on AND taskbar mode is on → always hidden.
 *     (Without taskbar mode the edge button is the only reopen affordance.)
 *   - Otherwise → visible when at least one tab is assigned to secondary.
 *
 * Mobile logic (never affected by hideDrawerOpenCloseButtons):
 *   - Visible when at least one secondary tab (has-tabs).
 *   - Mutual-exclusion body classes (canvas-ux-mobile-*) handle the
 *     actual desktop-vs-secondary toggle — managed by mobile-exclusion.ts.
 */
export function updateDrawerTabVisibility(): void {
  const drawerTab = getSecondaryWrapper()?.querySelector(
    '.sidebar-ux-drawer-tab',
  ) as HTMLElement | null
  if (!drawerTab) return

  const hasSecondaryTabs = [...getTabAssignments()].some(([, s]) => s === 'secondary')

  // S8: Top/Bottom hides the edge handle on both platforms — the strip is
  // the reopen affordance (and the handle would overlap it).
  if (isHorizontalStrip()) {
    drawerTab.style.display = 'none'
    return
  }

  // Mobile: never apply hide setting; clear any stale desktop inline hide.
  if (_isMobileViewport()) {
    drawerTab.style.display = hasSecondaryTabs ? 'flex' : 'none'
    return
  }

  if (isHideDrawerOpenCloseButtonsEnabled()) {
    drawerTab.style.display = 'none'
    return
  }

  drawerTab.style.display = hasSecondaryTabs ? 'flex' : 'none'
}

/**
 * Remove the visual active highlight from all secondary tab buttons.
 * Does not clear `getActiveSecondaryTabId()` — memory of the last active
 * tab is retained for reopen / restore. Used when the drawer closes and
 * after layout restore finishes with the drawer closed (finishRestore
 * calls showSecondaryTab then applySecondaryOpenState; the open-state
 * path is a no-op when already closed, so highlight would otherwise stick).
 */
export function clearSecondaryTabButtonActive(): void {
  const tabList = getSecondaryTabList()
  if (!tabList) return
  for (const btn of tabList.querySelectorAll('button.sidebar-ux-tab-active')) {
    btn.classList.remove('sidebar-ux-tab-active')
  }
}

export function showSecondaryTab(tabId: string, opts?: { silent?: boolean }): void {
  // Record which tab is now active. Persistence is unified at the
  // setActiveSecondaryTabId choke point (dispatchTrackedActiveSync), so every
  // activation surface — clicks, reopen, placement-with-activation, handoff,
  // restore — converges the owned model (and layout.json) without per-surface
  // wiring. Restore/placement echoes are no-ops (applySyncActive guards).
  // `silent` is for RECONCILE-ISSUED activations (host.activate echoes the
  // model's own active into the chrome): the model is already the source, so
  // re-dispatching syncActive feeds the tracked-active ↔ reconcile loop
  // (each reconcile's activate flipped the tracked value, which dispatched
  // syncActive, which changed the model, which made the next reconcile
  // activate the other key — the 2026-08-27 swap-freeze SAVE_LAYOUT cascade).
  setActiveSecondaryTabId(tabId, opts)

  const secondaryContent = getSecondaryWrapper()?.querySelector('.sidebar-ux-panel-content') as HTMLElement | null

  // Iterate moved roots in the secondary content. Each root's
  // data-canvas-moved attribute carries the tabId; we activate the
  // matching root and deactivate all others. Works even when
  // getDrawerTabs is broken (LumiScript interference).
  const movedRoots = secondaryContent
    ? Array.from(secondaryContent.querySelectorAll('[data-canvas-moved]')) as HTMLElement[]
    : []
  let activeTitle = findMainTabButton(tabId)?.getAttribute('title') || ''
  for (const root of movedRoots) {
    const tid = root.getAttribute('data-canvas-moved') || ''
    if (tid === tabId) {
      root.setAttribute('data-canvas-active', '')
      // The main tab button is always in the DOM after a move (hidden via
      // display:none by hideMainTabButton), so findMainTabButton resolves
      // it. Read the title from the main button — the store's tab.title
      // is missing when LumiScript is installed.
      const mainBtn = findMainTabButton(tid)
      if (mainBtn) activeTitle = mainBtn.getAttribute('title') || ''
    } else {
      root.removeAttribute('data-canvas-active')
    }
  }

  // Update header title.
  if (activeTitle) {
    const title = getSecondaryWrapper()?.querySelector('.sidebar-ux-panel-title')
    if (title) title.textContent = activeTitle
  }

  // Update active state on tab buttons. CSS drives the active visual
  // via .sidebar-ux-tab-active — matches Lumiverse's .tabBtnActive
  // (ViewportDrawer.module.css:227-237). No inline style needed.
  //
  // Query via getSecondaryTabList() so the highlight still updates when
  // taskbarMode has reparented the list onto the pin host (outside
  // the secondary wrapper — wrapper.querySelector would miss the buttons).
  const allBtns = getSecondaryTabList()?.querySelectorAll(
    'button[data-tab-id]',
  ) as NodeListOf<HTMLElement> | undefined
  if (allBtns) {
    for (const btn of allBtns) {
      const isActive = btn.getAttribute('data-tab-id') === tabId
      btn.classList.toggle('sidebar-ux-tab-active', isActive)
      // Clear any leftover inline styles so CSS takes over.
      btn.style.color = ''
      btn.style.background = ''
      btn.style.boxShadow = ''
      btn.style.borderRadius = ''
      const label = btn.querySelector('.sidebar-ux-tab-label') as HTMLElement
      if (label) label.style.color = ''
    }
  }
}
