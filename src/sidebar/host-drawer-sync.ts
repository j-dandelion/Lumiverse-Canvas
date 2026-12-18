/**
 * Keep Lumiverse's own "drawer open" state in step with Canvas's drawers.
 *
 * While Canvas owns the main drawer, Lumiverse's native drawer is headless
 * (hidden by main-mirror-drawer's host-hide styles), but Lumiverse still
 * reads its store's `drawerOpen` for other things:
 *  - the Quick Toolbar (Lumiverse Suite) hides while a drawer covers the page
 *    ("Hide when overlaid") and marks the drawer tab it opened as pressed;
 *  - ViewportDrawer publishes `--chat-drawer-left/right` from it, which the
 *    chat column and the portrait side panel offset by.
 *
 * Canvas's tab activation opens the native drawer as a side effect and never
 * closed it, so Lumiverse believed its drawer was open for good. Two halves:
 *
 *  1. Canvas -> Lumiverse: `drawerOpen` follows "any Canvas drawer open".
 *     Written with setState (not the openDrawer/closeDrawer actions) so the
 *     explicit-navigation wrappers below never see our own writes.
 *  2. Lumiverse -> Canvas: an explicit `openDrawer(tab)` / `closeDrawer()`
 *     from outside Canvas (Quick Toolbar button, an extension) opens or
 *     closes the Canvas drawer that holds that tab, the way it would move the
 *     native drawer. Wired from tabs/host-navigation.ts.
 *
 * `--chat-drawer-left/right` are also pinned to Canvas's content-lane insets
 * so Lumiverse's own layout sits beside Canvas's drawers, not the hidden one.
 */
import type { Side } from '../core/model'
import { findHostStoreApi } from '../store'
import { CANVAS_MAIN_ACTIVE_CLASS } from './styles'
import { closeCanvasMainDrawer, isCanvasMainOpen, openCanvasMainDrawer } from './main-mirror-drawer'
import { closeSecondarySidebar, isSecondarySidebarOpen, openSecondarySidebar } from './secondary'
import { mainShellOwnsPrimarySurface } from '../host/lumiverse/implementation'
import { dispatchBatch, getHost, getModel } from '../recon/dispatch'
import { isOsModeEnabled } from '../settings/state'
import { commandDrawerOpen } from '../os/drawer-command'
import { CONTENT_INSET_L_VAR, CONTENT_INSET_R_VAR } from '../chat/reflow'
import { currentLifecycleGeneration, isLifecycleCurrent } from '../lifecycle/instance'
import { dlog } from '../debug/log'

const STYLE_ID = 'canvas-host-drawer-sync'

/** True while Canvas's drawers own the surface and the sync applies. */
export function canvasOwnsDrawers(): boolean {
  return mainShellOwnsPrimarySurface()
}

function anyCanvasDrawerOpen(): boolean {
  return isCanvasMainOpen() || isSecondarySidebarOpen()
}

/** Write Lumiverse's drawerOpen to match Canvas. No-op when it already does. */
export function reconcileHostDrawerOpen(): void {
  if (!canvasOwnsDrawers()) return
  const api = findHostStoreApi()
  const state = api?.getState?.() as { drawerOpen?: unknown } | undefined
  if (!api?.setState || typeof state?.drawerOpen !== 'boolean') return
  const want = anyCanvasDrawerOpen()
  if (state.drawerOpen === want) return
  dlog(`[host-drawer-sync] host drawerOpen ${state.drawerOpen} -> ${want}`)
  api.setState({ drawerOpen: want })
}

function sideOfLiveTab(liveId: string): { key: string; side: Side } | null {
  const host = getHost(), model = getModel()
  const key = host?.findKey(liveId as never)
  if (!key || !model) return null
  return { key, side: model.secondary.includes(key) ? 'secondary' : 'primary' }
}

function closeSide(side: Side): Promise<void> {
  const generation = currentLifecycleGeneration()
  return dispatchBatch([{ t: 'setDrawer', side, open: false }]).then(() => {
    if (!isLifecycleCurrent(generation)) return
    if (isOsModeEnabled() && commandDrawerOpen(side, false)) return
    if (side === 'primary') closeCanvasMainDrawer(); else closeSecondarySidebar()
  })
}

/**
 * An explicit Lumiverse `openDrawer(tab?)` from outside Canvas. With a tab,
 * show it in the Canvas drawer that holds it; without one, open the main
 * drawer (the native edge tab's behaviour).
 */
export async function routeExplicitOpen(tab: unknown): Promise<void> {
  if (!canvasOwnsDrawers()) return
  const generation = currentLifecycleGeneration()
  const target = typeof tab === 'string' && tab ? sideOfLiveTab(tab) : null
  if (typeof tab === 'string' && tab && !target) {
    // A tab Canvas does not hold (hidden): nothing to show it in.
    dlog(`[host-drawer-sync] open "${tab}": no Canvas tab, ignored`)
    reconcileHostDrawerOpen()
    return
  }
  if (target) {
    if (isOsModeEnabled()) {
      const actions = await import('../os/actions')
      if (!isLifecycleCurrent(generation)) return
      await actions.openWindowInOwningDrawerByLiveId(tab as string)
      return
    }
    await dispatchBatch([{ t: 'activate', key: target.key as never, side: target.side }, { t: 'setDrawer', side: target.side, open: true }])
    if (!isLifecycleCurrent(generation)) return
    await getHost()?.activate(target.side, tab as never)
    if (!isLifecycleCurrent(generation)) return
    if (target.side === 'primary') openCanvasMainDrawer(); else openSecondarySidebar()
    return
  }
  await dispatchBatch([{ t: 'setDrawer', side: 'primary', open: true }])
  if (!isLifecycleCurrent(generation)) return
  if (!(isOsModeEnabled() && commandDrawerOpen('primary', true))) openCanvasMainDrawer()
}

/**
 * An explicit Lumiverse `closeDrawer()` from outside Canvas: close the Canvas
 * drawer showing Lumiverse's current tab, else whichever Canvas drawer is open
 * (main first).
 */
export async function routeExplicitClose(): Promise<void> {
  if (!canvasOwnsDrawers()) return
  const tab = (findHostStoreApi()?.getState?.() as { drawerTab?: unknown } | undefined)?.drawerTab
  const target = typeof tab === 'string' && tab ? sideOfLiveTab(tab) : null
  const open = (side: Side) => side === 'primary' ? isCanvasMainOpen() : isSecondarySidebarOpen()
  const side: Side | null = target && open(target.side)
    ? target.side
    : isCanvasMainOpen() ? 'primary' : isSecondarySidebarOpen() ? 'secondary' : null
  if (side) await closeSide(side)
  reconcileHostDrawerOpen()
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  // Lumiverse writes these inline on [data-app-root] from its hidden drawer;
  // !important in a sheet wins over a non-important inline value.
  style.textContent = `
    html.${CANVAS_MAIN_ACTIVE_CLASS} [data-app-root] {
      --chat-drawer-left: var(${CONTENT_INSET_L_VAR}, 0px) !important;
      --chat-drawer-right: var(${CONTENT_INSET_R_VAR}, 0px) !important;
    }
  `
  document.head.appendChild(style)
}

/** Start the Canvas -> Lumiverse half. Returns the stop function. */
export function startHostDrawerSync(): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {}
  const generation = currentLifecycleGeneration()
  injectStyles()
  let scheduled = false
  const schedule = () => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      if (isLifecycleCurrent(generation)) reconcileHostDrawerOpen()
    })
  }
  // Canvas open/close: the main shell toggles an <html> class (and the boot
  // restore guard lifts by removing one); both shells stamp data-drawer-open.
  const observer = new MutationObserver(schedule)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['data-drawer-open'], subtree: true })
  schedule()
  return () => {
    observer.disconnect()
    document.getElementById(STYLE_ID)?.remove()
  }
}
