// Secondary sidebar context menu (Canvas-owned DOM menu).
//
// This menu appears when right-clicking a tab in the secondary sidebar.
// The main sidebar's context menu is now handled by injection into
// Lumiverse's built-in ContextMenu (context-menu/index.ts).
//
// Menu items (in order):
//   1. Toggle labels — toggle showTabLabels on the host drawer
//   2. Configure tabs — open the Canvas Configure Tabs modal
//   3. Divider
//   4. Move to … — reassign tab between main/second drawer (gated)
//
// Extracted from buttons.ts to isolate the context menu DOM construction,
// menu item creation, positioning, and event handlers from the tab button
// management logic.

import { safeTopPx } from '../dom/safe-area'
import { itemId, relocateOrganizationItem } from '../core/organization'
import type { Side } from '../core/model'
import { getTabSidebar } from '../tabs/assignment'
import { getHost, getModel, dispatchMoveByLiveId, placementFirstMoveByLiveId } from '../recon/dispatch'
import { getSettings, isOsModeEnabled } from '../settings/state'
import { injectStyles } from '../debug/styles'
import { dlog } from '../debug/log'
import { isShowTabLabels, syncSecondaryTabLabels } from '../sidebar/drawer-sync'
import { patchHostDrawerSettings } from '../dom/host-settings'
// Lazy (not static): configure-modal → configure-model → configure-catalog
// forms an import cycle with the store chain (store → drawer-observer →
// cleanup → assignment → buttons → here). With a static import, any entry
// that loads configure-catalog first hits configure-model's
// `new Set(BUILTIN_TAB_IDS)` while the catalog module is still
// uninitialized (ReferenceError). The menu item loads the modal lazily
// anyway — no behavior change.

// Test seam for showAssignmentMenu — allows tests to override the real implementation
let _showAssignmentMenuOverride: ((x: number, y: number, tabId: string, tabTitle: string, originatingTarget?: HTMLElement | null) => void) | null = null
export function __setShowAssignmentMenuForTest(fn: typeof _showAssignmentMenuOverride): void {
  _showAssignmentMenuOverride = fn
}

let _contextMenu: HTMLElement | null = null
let _organizationDismiss: (() => void) | null = null
// Tracks the element that originated the currently-open menu. Used to
// ignore the synthesized click that browsers dispatch at the end of a
// long-press — when that click lands on the same element that opened
// the menu, it would otherwise immediately close it.
let _lastContextMenuTarget: HTMLElement | null = null

export function hideAssignmentMenu(): void {
  _organizationDismiss?.(); _organizationDismiss = null
  if (_contextMenu) {
    _contextMenu.remove()
    _contextMenu = null
  }
  _lastContextMenuTarget = null
}

export function showAssignmentMenu(
  x: number, y: number, tabId: string, tabTitle: string,
  originatingTarget?: HTMLElement | null,
) {
  if (_showAssignmentMenuOverride) {
    _showAssignmentMenuOverride(x, y, tabId, tabTitle, originatingTarget)
    return
  }

  const secondEnabled = getSettings().secondSidebarEnabled
  const currentSidebar = getTabSidebar(tabId)
  const onSecondary = currentSidebar === 'secondary'

  // Build label state for "Move to ..." item.
  const moveLabel = onSecondary ? 'Move to main drawer' : 'Move to second drawer'
  const moveTarget: 'primary' | 'secondary' = onSecondary ? 'primary' : 'secondary'

  // Gate: omit "Move to second drawer" when second drawer is disabled,
  // but always allow "Move to main drawer" for secondary-assigned tabs.
  const canShowMove = moveTarget === 'primary' || secondEnabled

  if (!_contextMenu) {
    _contextMenu = createAssignmentContextMenu()
    document.body.appendChild(_contextMenu)
  }

  _contextMenu.innerHTML = ''

  // 1. Toggle labels — match host ViewportDrawer wording + danger color
  // (host: hideTabLabels/showTabLabels i18n, danger: showTabLabels).
  const showLabels = isShowTabLabels()
  const toggleLabel = showLabels ? 'Hide tab labels' : 'Show tab labels'
  const toggleItem = createAssignmentContextMenuItem(toggleLabel, () => {
    const next = !showLabels
    // Host write first (updates host-settings cache synchronously).
    const ok = patchHostDrawerSettings({ showTabLabels: next })
    // Always stamp Canvas-owned secondary/mirror labels with the known
    // next value — do not gate on patch success. Host React may lag or
    // the fiber bridge may be NO-GO; secondary chrome still follows the click.
    // Pass `next` so we never re-read a pre-commit fiber snapshot.
    syncSecondaryTabLabels(next)
    if (ok) {
      // Host re-render (main tab strip 56→48) can fire ResizeObserver →
      // syncDrawerTabSettings → syncSecondaryTabLabels() without a force
      // arg. Re-stamp once after paint so a stale unforced re-read cannot
      // win the race before host cache/DOM settle.
      requestAnimationFrame(() => syncSecondaryTabLabels(next))
    }
  }, { danger: showLabels })
  _contextMenu.appendChild(toggleItem)

  // 2. Configure tabs
  const configureItem = createAssignmentContextMenuItem('Configure tabs', () => {
    void import('./configure-modal')
      .then((m) => m.openConfigureTabsModal())
      .catch((err) => console.warn('[tab-context-menu] configure modal load failed:', err))
  })
  _contextMenu.appendChild(configureItem)

  // 3. Divider
  if (canShowMove) {
    const divider = createDivider()
    _contextMenu.appendChild(divider)

    // 4. Move to …
    const moveItem = createAssignmentContextMenuItem(moveLabel, () => {
        dlog(`[tabmove] secondary context-menu CLICK: tabId="${tabId}" target=${moveTarget} label="${moveLabel}"`)
        // Placement-first: DOM work happens immediately, model catches up after.
        // See recon/dispatch.ts:placementFirstMoveByLiveId for the full rationale.
        void placementFirstMoveByLiveId(tabId, moveTarget).catch((err) => {
        console.warn('[tabmove] secondary context-menu placement-first move failed:', err)
        // Fallback: model-first path.
        void dispatchMoveByLiveId(tabId, false).catch((err2) => {
          console.warn('[tabmove] secondary context-menu dispatchMoveByLiveId fallback also failed:', err2)
        })
      })
    })
    _contextMenu.appendChild(moveItem)
  }

  // 5. OS-mode window operations (D14, spec §4.3): Minimize + Close. Minimize
  // is meaningful only for the drawer's OPEN/active window (minimizing an
  // already-minimized window is a no-op), so it is omitted unless the model's
  // active for this side resolves to this tab; Close stays for every visible
  // strip button (close-of-minimized = membership only; closing the displayed
  // window collapses the drawer per D7). Lazy-import avoids the load-order
  // cycle (this module ← os/panel-chrome ← os/actions → dispatch); the model
  // read is sync from the already-imported dispatch facade.
  if (isOsModeEnabled()) {
    const side: 'primary' | 'secondary' = currentSidebar === 'secondary' ? 'secondary' : 'primary'
    let windowOpen = false
    try {
      const host = getHost()
      const model = getModel()
      const key = host?.findKey?.(tabId) ?? null
      windowOpen = !!(key && model && model.active[side] === key)
    } catch {
      windowOpen = false
    }
    const divider = createDivider()
    _contextMenu.appendChild(divider)
    if (windowOpen) {
      const minimizeItem = createAssignmentContextMenuItem('Minimize', () => {
        void import('../os/actions').then((m) => m.minimizeWindowByLiveId(tabId, side))
      })
      _contextMenu.appendChild(minimizeItem)
    }
    const closeItem = createAssignmentContextMenuItem('Close', () => {
      void import('../os/actions').then((m) => m.closeWindowByLiveId(tabId))
    })
    _contextMenu.appendChild(closeItem)
  }

  _contextMenu.style.left = `${x}px`
  _contextMenu.style.top = `${y}px`
  _contextMenu.style.display = 'block'
  _lastContextMenuTarget = originatingTarget ?? null

  // Adjust if off-screen
  requestAnimationFrame(() => {
    const rect = _contextMenu!.getBoundingClientRect()
    // M6: keep the menu's top-left on screen too when it is larger than the
    // viewport (a phone in landscape), so its first items stay reachable.
    if (rect.right > window.innerWidth) {
      _contextMenu!.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`
    }
    const minTop = safeTopPx() + 8
    if (rect.bottom > window.innerHeight) {
      _contextMenu!.style.top = `${Math.max(minTop, window.innerHeight - rect.height - 8)}px`
    } else if (rect.top < minTop) {
      _contextMenu!.style.top = `${minTop}px`
    }
  })
}

function createAssignmentContextMenu(): HTMLElement {
  injectAssignmentContextMenuStyles()
  const menu = document.createElement('div')
  menu.className = 'canvas-tab-context-menu'
  menu.style.cssText = `
    position: fixed;
    z-index: 11000;
    min-width: 180px;
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    padding: 4px;
    background: var(--lumiverse-bg-deep);
    border: 1px solid var(--lumiverse-border);
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.04);
    animation: contextMenuIn 120ms ease-out forwards;
    transform-origin: top left;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    display: none;
  `
  return menu
}

/** Create a visual divider (role="separator") for the context menu. */
function createDivider(): HTMLElement {
  const div = document.createElement('div')
  div.setAttribute('role', 'separator')
  div.style.cssText = `
    height: 1px;
    margin: 4px 8px;
    background: var(--lumiverse-border);
    flex-shrink: 0;
  `
  return div
}

/**
 * Idempotent: creates <style id="canvas-ux-context-menu-styles"> in <head>
 * exactly once. Holds the `contextMenuIn` keyframe (which can't be declared
 * inline) and the body[data-glass] glass variant.
 */
function injectAssignmentContextMenuStyles(): void {
  injectStyles('canvas-ux-context-menu-styles', `
    @keyframes contextMenuIn {
      from { opacity: 0; transform: scale(0.92); }
      to   { opacity: 1; transform: scale(1); }
    }
    @media not (pointer: coarse) {
      body[data-glass] .canvas-tab-context-menu {
        background: color-mix(in srgb, var(--lumiverse-bg-deep) 80%, transparent) !important;
        backdrop-filter: blur(var(--lcs-glass-blur, 8px));
      }
    }
  `)
}

function createAssignmentContextMenuItem(label: string, onClick: () => void, opts?: { danger?: boolean }): HTMLElement {
  const item = document.createElement('button')
  item.style.cssText = `
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 12px;
    border: none;
    border-radius: 6px;
    background: none;
    color: ${opts?.danger ? 'var(--lumiverse-error, #e54545)' : 'var(--lumiverse-text)'};
    font-size: calc(12.5px * var(--lumiverse-font-scale, 1));
    font-family: inherit;
    cursor: pointer;
    transition: background 120ms ease;
    text-align: left;
  `
  item.textContent = label
  item.addEventListener('mouseenter', () => {
    item.style.background = opts?.danger ? 'var(--lumiverse-danger-015)' : 'var(--lumiverse-fill, rgba(255, 255, 255, 0.06))'
  })
  item.addEventListener('mouseleave', () => {
    item.style.background = 'none'
  })
  item.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick()
    hideAssignmentMenu()
  })
  return item
}

/** Organization menus identify real containers, never fabricated tab IDs. */
export function showOrganizationMenu(x: number, y: number, clickedSide: Side, id: string, originatingTarget?: HTMLElement): void {
  // Read the side from the model, not from the strip node's closure: a folder
  // or divider node created on one side keeps its listener after the item is
  // moved, so the captured side can be stale ("Move to main drawer" shown on
  // a folder that is already in the main drawer).
  const live = getModel()?.organization
  const side: Side = live?.primary.some(item => itemId(item) === id) ? 'primary'
    : live?.secondary.some(item => itemId(item) === id) ? 'secondary'
    : clickedSide
  hideAssignmentMenu()
  _contextMenu = createAssignmentContextMenu(); document.body.appendChild(_contextMenu)
  _contextMenu.appendChild(createAssignmentContextMenuItem('Configure tabs', () => { void import('./configure-modal').then(m => m.openConfigureTabsModal(id.replace(/^(folder|divider):/, ''))) }))
  if (getSettings().secondSidebarEnabled || side === 'secondary') _contextMenu.appendChild(createAssignmentContextMenuItem(side === 'primary' ? 'Move to second drawer' : 'Move to main drawer', () => {
    const model = getModel(); if (!model) return
    void import('./organization-actions').then(m => m.commitOrganization(org => relocateOrganizationItem(org, id, side === 'primary' ? 'secondary' : 'primary'))).catch(error => { void import('./organization-actions').then(m => m.showOrganizationError(error)) })
  }))
  _contextMenu.style.left = `${Math.max(8, x)}px`; _contextMenu.style.top = `${Math.max(safeTopPx() + 8, y)}px`; _contextMenu.style.display = 'block'; _lastContextMenuTarget = originatingTarget ?? null
  const outside = (event: Event) => { if (_contextMenu?.contains(event.target as Node)) return; hideAssignmentMenu() }
  const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hideAssignmentMenu() }
  document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape, true)
  _organizationDismiss = () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true) }
  requestAnimationFrame(() => { if (!_contextMenu) return; const rect = _contextMenu.getBoundingClientRect(); if (rect.right > window.innerWidth) _contextMenu.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`; if (rect.bottom > window.innerHeight) _contextMenu.style.top = `${Math.max(safeTopPx() + 8, window.innerHeight - rect.height - 8)}px` })
}
