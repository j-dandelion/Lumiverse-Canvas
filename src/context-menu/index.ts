// Canvas tab context menu — injection into Lumiverse's built-in menu.
//
// Instead of maintaining a separate DOM menu for tabs in the main sidebar,
// we inject a "Move to second sidebar" / "Move to main drawer" item into
// Lumiverse's own ContextMenu (rendered via React portal to document.body)
// for both built-in tabs (Characters, History, ...) and extension tabs
// (LumiBooks, Hone, ...). The Settings tab is excluded (see isSettingsButton).
//
// The secondary sidebar keeps its own Canvas-owned context menu
// (showAssignmentMenu in tabs/buttons.ts) since Lumiverse doesn't
// render tabs there.
//
// Event flow:
//   1. User right-clicks a tab → contextmenu event fires
//   2. docCtxCapture (capture phase) detects the tab, sets _pendingTabInfo.
//      Does NOT call stopPropagation() — Lumiverse's handler fires normally.
//   3. Lumiverse renders ContextMenu portal to document.body
//   4. MutationObserver detects the new menu element
//   5. requestAnimationFrame (ensures React committed the DOM)
//   6. Canvas appends divider + move button into the menu
//
// findLumiverseContextMenu is exported for reuse by configure-intercept.ts.

import { getMainSidebar } from '../dom/lumiverse'
import { findStoreData, getDrawerTabs } from '../store'
import { getTabSidebar } from '../tabs/assignment'
import { dispatchMoveByLiveId, getHost, getModel, placementFirstMoveByLiveId } from '../recon/dispatch'
import { getSettings, isOsModeEnabled } from '../settings/state'
import { hideAssignmentMenu } from '../tabs/tab-context-menu'
import { isSettingsButton } from '../tabs/buttons'
import { isShowTabLabels } from '../sidebar/drawer-sync'
import { dlog, dwarn } from '../debug/log'

/**
 * Re-clamp the Lumiverse context menu position after Canvas has injected
 * additional items that increased its height. Mirrors the clamping logic
 * in Lumiverse's ContextMenu.tsx useLayoutEffect (lines 152-167).
 */
function clampMenuToViewport(menu: HTMLElement): void {
  const uiScale = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--lumiverse-ui-scale'),
  ) || 1
  const rect = menu.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (rect.right > vw - 8) {
    menu.style.left = `${(vw - rect.width - 8) / uiScale}px`
  }
  if (rect.bottom > vh - 8) {
    menu.style.top = `${(vh - rect.height - 8) / uiScale}px`
  }
}

// --- Main sidebar injection state ---

interface PendingTabInfo {
  tabId: string
  currentSidebar: 'primary' | 'secondary'
  btn: HTMLElement
}

let _pendingTabInfo: PendingTabInfo | null = null
let _injected = false
let _observer: MutationObserver | null = null

// --- MutationObserver: detect Lumiverse's ContextMenu portal ---

// Detection uses 5 heuristics (last child of body + DIV + position:fixed +
// z-index:11000 + contains button). Canvas's own menus are removed synchronously
// before this observer fires, so false positives are not a practical concern.
export function findLumiverseContextMenu(): HTMLElement | null {
  // Lumiverse's ContextMenu component portals to document.body.
  // It's a div with position:fixed and z-index:11000 (ContextMenu.module.css).
  // The class name is CSS-module-hashed in production, so we match by
  // DOM position (last child of body) + computed style.
  const last = document.body.lastElementChild as HTMLElement | null
  if (!last || last.tagName !== 'DIV') return null
  const style = getComputedStyle(last)
  if (style.position !== 'fixed') return null
  if (style.zIndex !== '11000') return null
  // Sanity: must contain at least one button (Lumiverse's menu items)
  if (!last.querySelector('button')) return null
  return last
}

/**
 * Align host tab ContextMenu "Hide/Show tab labels" item with Canvas's
 * isShowTabLabels() — the optimistic host-settings cache after intercept
 * Hide/Show. Host React can lag or miss fiber setSetting (NO-GO), so the
 * main-mirror menu kept saying "Hide tab labels" after labels were already
 * hidden. Secondary uses a Canvas-owned menu; main-mirror uses host menu.
 *
 * English wording matches secondary tab-context-menu and host en i18n.
 *
 * Host reuses the same ContextMenu portal for non-tab surfaces (message
 * long-press, extension install, …). Only rewrite a button that already
 * looks like the labels toggle, or a menu that clearly is the tab menu
 * (contains "Configure tabs"). Never rewrite foreign first items by index.
 */
export function stampHostTabLabelsMenuItem(menu: HTMLElement): void {
  const buttons = Array.from(menu.querySelectorAll('button')) as HTMLElement[]
  if (buttons.length === 0) return

  const norm = (t: string | null | undefined) =>
    (t ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
  const isLabelsLabel = (t: string) => t === 'hide tab labels' || t === 'show tab labels'
  const isConfigureLabel = (t: string) => t === 'configure tabs'

  // Prefer an existing labels-worded button; else first button only if this
  // is a tab menu (has Configure tabs).
  let btn: HTMLElement | null =
    buttons.find((b) => isLabelsLabel(norm(b.textContent))) ?? null
  if (!btn) {
    const looksLikeTabMenu = buttons.some((b) => isConfigureLabel(norm(b.textContent)))
    if (!looksLikeTabMenu) {
      dlog('[tabmove] stampHostTabLabelsMenuItem: skip non-tab menu')
      return
    }
    btn = buttons[0] ?? null
  }
  if (!btn) return

  const show = isShowTabLabels()
  const label = show ? 'Hide tab labels' : 'Show tab labels'
  if (btn.textContent !== label) {
    btn.textContent = label
  }
  // Host applies .itemDanger via CSS module (hashed). Inline color matches
  // secondary menu + host --lumiverse-error when labels are visible.
  btn.style.color = show
    ? 'var(--lumiverse-error, #e54545)'
    : 'var(--lumiverse-text)'
  dlog('[tabmove] stampHostTabLabelsMenuItem', { show, label })
}

function startObserver(): void {
  if (_observer) return
  _observer = new MutationObserver(() => {
    // Give React one frame to commit the DOM after state update.
    requestAnimationFrame(() => {
      const menu = findLumiverseContextMenu()
      if (!menu) return
      // Always rewrite labels wording from Canvas cache (idempotent per open).
      if (menu.dataset.canvasLabelsSynced !== '1') {
        stampHostTabLabelsMenuItem(menu)
        menu.dataset.canvasLabelsSynced = '1'
      }
      if (_injected || !_pendingTabInfo) {
        // Labels stamped; Move inject already done or not needed this open.
        if (!_pendingTabInfo) stopObserver()
        return
      }
      injectCanvasItem(menu, _pendingTabInfo)
      _injected = true
      _pendingTabInfo = null
      stopObserver()
    })
  })
  _observer.observe(document.body, { childList: true })
}

function stopObserver(): void {
  if (_observer) {
    _observer.disconnect()
    _observer = null
  }
}

// --- Injection: append Canvas items into Lumiverse's rendered menu ---

/** Divider — matches Lumiverse's ContextMenu.module.css .divider. */
function appendMenuDivider(menu: HTMLElement): void {
  const divider = document.createElement('div')
  divider.style.cssText = 'height:1px;margin:4px 8px;background:var(--lumiverse-border)'
  menu.appendChild(divider)
}

/** Dismiss the host menu the way the move item always has: Escape keydown
 *  (Lumiverse's ContextMenu binds document keydown; it also closes on
 *  outside click). */
function dismissHostMenu(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
}

/**
 * Wording heuristic shared with stampHostTabLabelsMenuItem: a genuine host tab
 * menu carries the labels toggle and/or Canvas's "Configure tabs" item. The OS
 * Minimize/Close pair is destructive — never inject it into a foreign body
 * portal (message long-press, extension install, …) that happens to match
 * findLumiverseContextMenu.
 */
function menuLooksLikeTabMenu(menu: HTMLElement): boolean {
  const norm = (t: string | null | undefined) =>
    (t ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
  const buttons = Array.from(menu.querySelectorAll('button')) as HTMLElement[]
  return buttons.some((b) => {
    const t = norm(b.textContent)
    return t === 'hide tab labels' || t === 'show tab labels' || t === 'configure tabs'
  })
}

/**
 * Append a Canvas menu item, copying styles from Lumiverse's first existing
 * menu button so visual consistency holds across themes and UI scales.
 * Clicking stops propagation, runs `onClick`, then dismisses the host menu.
 */
function appendCanvasMenuItem(
  menu: HTMLElement,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const refBtn = menu.querySelector('button') as HTMLElement | null
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.textContent = label

  if (refBtn) {
    // Copy computed styles from an existing Lumiverse menu item.
    const rs = getComputedStyle(refBtn)
    btn.style.cssText = [
      'display', 'alignItems', 'gap', 'width', 'padding',
      'border', 'borderRadius', 'background', 'fontFamily',
      'cursor', 'transition', 'textAlign',
    ].map(p => `${p.replace(/([A-Z])/g, '-$1').toLowerCase()}:${rs.getPropertyValue(p.replace(/([A-Z])/g, '-$1').toLowerCase())}`).join(';')
    // Override color and font-size to match .item (not .itemDanger / .itemActive)
    btn.style.color = 'var(--lumiverse-text)'
    btn.style.fontSize = 'calc(12.5px * var(--lumiverse-font-scale, 1))'
  } else {
    // Fallback if no reference button found (shouldn't happen).
    btn.style.cssText = `
      display:flex;align-items:center;gap:8px;width:100%;
      padding:8px 12px;border:none;border-radius:6px;background:none;
      color:var(--lumiverse-text);
      font-size:calc(12.5px * var(--lumiverse-font-scale, 1));
      font-family:inherit;cursor:pointer;transition:background 120ms ease;
      text-align:left;
    `
  }

  btn.addEventListener('mouseenter', () => {
    btn.style.background = 'var(--lumiverse-fill, rgba(255, 255, 255, 0.06))'
  })
  btn.addEventListener('mouseleave', () => {
    btn.style.background = 'none'
  })
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick()
    dismissHostMenu()
  })

  menu.appendChild(btn)
  return btn
}

function injectCanvasItem(menu: HTMLElement, info: PendingTabInfo): void {
  // Host menu button[0] wording — always (even when Move inject aborts).
  if (menu.dataset.canvasLabelsSynced !== '1') {
    stampHostTabLabelsMenuItem(menu)
    menu.dataset.canvasLabelsSynced = '1'
  }

  // Derive the move label from the tab's current sidebar assignment only
  // (open/closed state does not change the move action). `currentSidebar` is
  // the capture-time source (docCtxCapture → getTabSidebar) and is also the
  // OS Minimize side — keep one source so the label and the action agree.
  let label: string
  let targetSidebar: 'primary' | 'secondary'
  if (info.currentSidebar === 'secondary') {
    label = 'Move to main drawer'
    targetSidebar = 'primary'
  } else {
    label = 'Move to second drawer'
    targetSidebar = 'secondary'
  }

  // [Canvas:tabmove] Injection decision — surface the label/target so we
  // can confirm the right-click flow reached this point and made the
  // correct branch decision. If the user reports "the right-click option
  // does nothing", we need to know whether (a) the option was injected
  // with the right label, (b) the click handler fired, and (c) assignTab
  // took the right branch. The probe below covers (a).
  dlog(`[tabmove] injectCanvasItem: tabId="${info.tabId}" currentSidebar=${info.currentSidebar} -> target=${targetSidebar} label="${label}"`)

  // Don't show the move option when the second sidebar is disabled —
  // there's nothing to move to. Labels stamp above still ran; the OS block
  // below is independent of the move gate.
  const canShowMove =
    targetSidebar === 'primary' || getSettings().secondSidebarEnabled
  if (canShowMove) {
    appendMenuDivider(menu)
    appendCanvasMenuItem(menu, label, () => {
      // [Canvas:tabmove] Click handler — confirms the user actually clicked.
      // Placement-first: the DOM work happens immediately (the user sees the
      // move), then the owned model catches up via a `move` intent. See
      // recon/dispatch.ts:placementFirstMoveByLiveId for the full rationale.
      dlog(`[tabmove] context-menu CLICK: tabId="${info.tabId}" target=${targetSidebar} label="${label}"`)
      void placementFirstMoveByLiveId(info.tabId, targetSidebar).catch((err) => {
        dwarn('[tabmove] context-menu placement-first move failed:', err)
        // Fallback: try the model-first path so the user can still see the move
        // even if the direct placement failed (e.g. host bridge not yet ready).
        void dispatchMoveByLiveId(info.tabId, false).catch((err2) => {
          dwarn('[tabmove] context-menu dispatchMoveByLiveId fallback also failed:', err2)
        })
      })
    })
  } else {
    dwarn(`[tabmove] injectCanvasItem: move ABORTED — secondSidebarEnabled=false, move not injected for tabId="${info.tabId}"`)
  }

  // OS mode (spec D14, §4.3): Minimize + Close for the main drawer's tab
  // menu. Minimize only applies to the drawer's OPEN/active window (the model
  // active is the predicate; a minimized window's item would be a no-op), so
  // it is omitted unless this tab is that window. Close stays for any visible
  // strip button. The secondary drawer keeps its Canvas-owned menu
  // (tabs/tab-context-menu.ts). Lazy-import avoids the load-order cycle
  // (this module ← os/panel-chrome ← os/actions → dispatch). The identity
  // guard keeps the destructive pair off foreign body portals.
  if (isOsModeEnabled() && menuLooksLikeTabMenu(menu)) {
    const side = info.currentSidebar
    let windowOpen = false
    try {
      const host = getHost()
      const model = getModel()
      const key = host?.findKey?.(info.tabId) ?? null
      windowOpen = !!(key && model && model.active[side] === key)
    } catch {
      windowOpen = false
    }
    appendMenuDivider(menu)
    if (windowOpen) {
      appendCanvasMenuItem(menu, 'Minimize', () => {
        void import('../os/actions')
          .then((m) => m.minimizeWindowByLiveId(info.tabId, side))
          .catch((err) => dwarn('[os] context-menu minimize failed:', err))
      })
    }
    appendCanvasMenuItem(menu, 'Close', () => {
      void import('../os/actions')
        .then((m) => m.closeWindowByLiveId(info.tabId))
        .catch((err) => dwarn('[os] context-menu close failed:', err))
    })
  }

  // Re-clamp after injection: the added items may have pushed the menu
  // below the viewport. Lumiverse's initial clamp ran before we injected.
  // No rAF needed — getBoundingClientRect() forces synchronous layout.
  clampMenuToViewport(menu)
}

/** Test-only: drive the host-menu injection without the DOM observer. */
export function __injectCanvasItemForTest(
  menu: HTMLElement,
  tabId: string,
  currentSidebar: 'primary' | 'secondary',
): void {
  injectCanvasItem(menu, { tabId, currentSidebar, btn: menu })
}

// --- Document-level listeners ---

let _contextMenuListenersActive = false
let _handlers: {
  docCtxCapture: ((e: Event) => void) | null
  docClick: ((e: Event) => void) | null
  docScroll: ((e: Event) => void) | null
  docKey: ((e: KeyboardEvent) => void) | null
} = { docCtxCapture: null, docClick: null, docScroll: null, docKey: null }

export function startContextMenuListener(): void {
  if (_contextMenuListenersActive) return

  const docCtxCapture = (e: Event) => {
    const evt = e as MouseEvent

    // A touch long press opens the Canvas menu right under the finger. The
    // browser's own long-press contextmenu (fired after Canvas's 450ms timer,
    // and moved by touch adjustment onto nearby text like "Configure tabs")
    // can then land on the menu itself. It must not close the menu it just
    // opened, nor select its text or show the native menu.
    if ((evt.target as Element | null)?.closest?.('.canvas-tab-context-menu')) {
      evt.preventDefault()
      evt.stopPropagation()
      return
    }

    // Close any open Canvas context menu (from secondary sidebar).
    hideAssignmentMenu()

    // Capture _pendingTabInfo for main sidebar injection.
    // Must run in capture phase because Lumiverse's useLongPress.onContextMenu
    // calls stopPropagation() in the bubble phase, preventing bubble-phase
    // document listeners from firing.
    const target = evt.target as HTMLElement
    const tabBtn = target?.closest?.('button[title]') as HTMLElement | null
    if (!tabBtn || tabBtn.hasAttribute('data-canvas-organization') || String(tabBtn.className).includes('folderTabBtn')) { _pendingTabInfo = null; return }

    // Skip the Settings button (in .sidebarBottom, not a real tab).
    // Both built-in tabs and extension tabs get the move option.
    if (isSettingsButton(tabBtn)) { _pendingTabInfo = null; return }

    // Main-mirror strip buttons are Canvas-owned (outside host React).
    // onMirrorContextMenu forwards a synthetic contextmenu to the host twin;
    // inject runs on that host path. Skip the original mirror event so we
    // do not set/clear pending before the forward.
    if (tabBtn.classList.contains('sidebar-ux-main-tab-mirror-btn')) {
      dlog('[tabmove] docCtxCapture: main-mirror btn — host forward handles it')
      _pendingTabInfo = null
      return
    }

    // Only for main sidebar — findStoreData + getDrawerTabs resolves the tab.
    const sidebar = getMainSidebar()
    if (!sidebar || !sidebar.contains(tabBtn)) {
      dlog('[tabmove] docCtxCapture: skip (not in host sidebar)', {
        title: tabBtn.getAttribute('title'),
        classes: tabBtn.className,
      })
      _pendingTabInfo = null
      return
    }

    const title = tabBtn.getAttribute('title') || ''
    // Resolve the tabId. Built-in tabs have a canonical data-tab-id on the
    // button itself (Lumiverse's ViewportDrawer.tsx:226 sets it for built-in
    // tabs but not for extension tabs at line 247). Use it directly when
    // present — it's the only reliable id for built-ins, since the store
    // title lookup can miss (e.g. the "Extensions" built-in's localized
    // title "Extensions" doesn't always match the cached store snapshot,
    // causing the previous code to fall through to passing the title as
    // the tabId, which DrawerObserver and the store then both fail to find).
    // For extension tabs, fall back to the store lookup which uses the
    // title to match against the Lumiverse store's DrawerTab entries.
    const dataTabId = tabBtn.getAttribute('data-tab-id')
    let tabId: string
    if (dataTabId) {
      tabId = dataTabId
    } else {
      findStoreData(true)
      const tabs = getDrawerTabs()
      const matchedTab = tabs.find(t => t.title === title)
      tabId = matchedTab?.id || title
    }
    const currentSidebar = getTabSidebar(tabId)

    // [Canvas:tabmove] Right-click entry probe — confirms the right-click
    // handler fired, captured a tabId, and is about to start the observer
    // that will inject the move item.
    dlog(
      `[tabmove] docCtxCapture: tabBtn title="${title}" data-tab-id="${dataTabId || '(none)'}" ` +
      `-> resolved tabId="${tabId}" currentSidebar=${currentSidebar} ` +
      `(source=${dataTabId ? 'data-tab-id' : 'store-title-fallback'})`
    )

    _pendingTabInfo = { tabId, currentSidebar, btn: tabBtn }
    _injected = false
    startObserver()
  }

  const docClick = (e: Event) => {
    // Close Canvas menu (secondary sidebar) on outside click only.
    // Clicks on menu items stopPropagation, but defend against any path
    // that still bubbles so we never remove the menu before the item
    // handler runs (would drop Hide/Show labels, Configure, Move).
    const t = e.target as Node | null
    const menu = document.querySelector('.canvas-tab-context-menu')
    if (menu && t && menu.contains(t)) return
    hideAssignmentMenu()
  }
  // The menu scrolls itself when taller than the viewport (M6); only an
  // outside scroll closes it.
  const docScroll = (e: Event) => {
    const t = e.target as Node | null
    const menu = document.querySelector('.canvas-tab-context-menu')
    if (menu && t && menu.contains(t)) return
    hideAssignmentMenu()
  }
  const docKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') hideAssignmentMenu()
  }

  document.addEventListener('contextmenu', docCtxCapture, true)
  document.addEventListener('click', docClick)
  document.addEventListener('scroll', docScroll, true)
  document.addEventListener('keydown', docKey)

  _handlers = { docCtxCapture, docClick, docScroll, docKey }
  _contextMenuListenersActive = true
}

export function stopContextMenuListener(): void {
  if (!_contextMenuListenersActive) return
  const h = _handlers
  if (h.docCtxCapture) document.removeEventListener('contextmenu', h.docCtxCapture, true)
  if (h.docClick) document.removeEventListener('click', h.docClick)
  if (h.docScroll) document.removeEventListener('scroll', h.docScroll, true)
  if (h.docKey) document.removeEventListener('keydown', h.docKey)
  _handlers = { docCtxCapture: null, docClick: null, docScroll: null, docKey: null }
  _contextMenuListenersActive = false
  stopObserver()
  _pendingTabInfo = null
  _injected = false
  hideAssignmentMenu()
}
