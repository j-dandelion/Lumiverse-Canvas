import { callHostStoreAction, findHostStoreApi } from '../store'
import { dlog } from '../debug/log'
import { getHostDrawerSettings } from '../dom/host-settings'
import { getFiberFromElement } from '../dom/fiber'
import { getMainSidebar } from '../dom/lumiverse'
import { dispatch, getHost, getModel } from '../recon/dispatch'
import { currentLifecycleGeneration, isLifecycleCurrent } from '../lifecycle/instance'
import { findMainTabButton } from './buttons'
import { preloadHostDrawerTab } from './host-preload'

/** Staging keeps folder browsing in a local React hook. A store navigation
 * alone cannot leave it when the target is the already remembered tab. */
export function leaveNativeFolderBrowser(): void {
  const layout = getHostDrawerSettings()?.layout
  if (!Array.isArray(layout)) return
  const ids = new Set(layout.filter(item => item?.type === 'folder').map(item => item.id))
  const sidebar = getMainSidebar(); if (!sidebar) return
  let fiber = getFiberFromElement(sidebar) as any
  while (fiber) {
    let hook = fiber.memoizedState
    for (let i = 0; hook && i < 60; i++, hook = hook.next) {
      if (typeof hook.memoizedState === 'string' && ids.has(hook.memoizedState) && typeof hook.queue?.dispatch === 'function') hook.queue.dispatch(null)
    }
    fiber = fiber.return
  }
}

let internalNavigation = 0

/** Council view aliases are stored as the council tab. */
function canonicalHostTabId(id: string): string {
  return id === 'ooc' || id === 'feedback' ? 'council' : id
}

function hostDrawerTab(): string | null {
  const tab = findHostStoreApi()?.getState?.()?.drawerTab
  return typeof tab === 'string' && tab ? tab : null
}

function hostHasTab(id: string): boolean {
  const tab = hostDrawerTab()
  return tab != null && canonicalHostTabId(tab) === canonicalHostTabId(id)
}

export function navigateHostTab(id: string, suppliedButton?: HTMLElement | null): boolean {
  internalNavigation++
  try {
    // Start the host chunk warmup before click / setDrawerTab / openDrawer.
    // Same-tick preload does not hide a cold import by itself; pointerdown
    // on the Canvas button is the head start. This covers paths that never
    // hit the host onClick (folder anchors, store fallback).
    preloadHostDrawerTab(id, suppliedButton ?? null)
    leaveNativeFolderBrowser()
    const button = suppliedButton ?? findMainTabButton(id) as HTMLElement | null
    // Ordinary buttons keep their host handler (including native side effects).
    // A visible click is not proof of selection: while Canvas owns the surface
    // the host onClick can no-op and leave drawerTab on the previous tab.
    const visible = !!button && button.getAttribute('aria-hidden') !== 'true'
    if (visible) button.click()
    if (hostHasTab(id)) return true
    if (visible) {
      dlog(`[tabmove] host click did not select ${id} (drawerTab=${hostDrawerTab() ?? 'none'}); setDrawerTab`)
      // Do not openDrawer: that forces the host drawer open and can reopen
      // a persisted-closed shell. setDrawerTab only changes the rendered tab.
      return callHostStoreAction('setDrawerTab', id)
    }
    return callHostStoreAction('openDrawer', id)
  } finally { internalNavigation-- }
}

/** Native buttons, keyboard navigation, and SDK callers can select the same
 * remembered ID without changing host state. Observe their explicit action,
 * keeping Canvas's own content-mounting calls out of the selection policy. */
export function observeExplicitHostNavigation(): () => void {
  const api = findHostStoreApi(), original = api?.getState?.()?.openDrawer
  if (!api?.setState || typeof original !== 'function') return () => {}
  const generation = currentLifecycleGeneration()
  const wrapped = function (this: unknown, ...args: unknown[]) {
    // A programmatic button.click() (Canvas parking a tab's content, e.g. the
    // remembered leaf while restoring a folder browser on boot) arrives as an
    // untrusted event. Only a real user action or an SDK call counts as the
    // explicit navigation that leaves the folder browser.
    const ev = typeof window !== 'undefined' ? (window as { event?: Event }).event : undefined
    const synthetic = !!ev && ev.isTrusted === false
    if (!internalNavigation && !synthetic && isLifecycleCurrent(generation) && typeof args[0] === 'string') {
      const key = getHost()?.findKey(args[0]), model = getModel()
      if (key && model) {
        const side = model.secondary.includes(key) ? 'secondary' : 'primary'
        if (model.folderBrowser?.[side]) void dispatch({ t: 'activate', key, side })
      }
    }
    const result = original.apply(this, args)
    // Quick Toolbar / extension opening a drawer tab: show it in Canvas.
    if (!internalNavigation && !synthetic && isLifecycleCurrent(generation)) {
      const tab = args[0]
      void import('../sidebar/host-drawer-sync').then(m => { if (isLifecycleCurrent(generation)) return m.routeExplicitOpen(tab) }).catch(() => {})
    }
    return result
  }
  const originalClose = api.getState?.()?.closeDrawer
  const wrappedClose = function (this: unknown, ...args: unknown[]) {
    const ev = typeof window !== 'undefined' ? (window as { event?: Event }).event : undefined
    const synthetic = !!ev && ev.isTrusted === false
    const result = typeof originalClose === 'function' ? originalClose.apply(this, args) : undefined
    // Quick Toolbar toggle / extension closing the drawer: close Canvas's.
    if (!internalNavigation && !synthetic && isLifecycleCurrent(generation)) {
      void import('../sidebar/host-drawer-sync').then(m => { if (isLifecycleCurrent(generation)) return m.routeExplicitClose() }).catch(() => {})
    }
    return result
  }
  const originalModal = api.getState?.()?.openModal
  const wrappedModal = function (this: unknown, ...args: unknown[]) {
    if (args[0] === 'configureTabs' && isLifecycleCurrent(generation)) {
      void import('./configure-modal').then(module => { if (isLifecycleCurrent(generation)) void module.openConfigureTabsModal() })
      return
    }
    if (typeof originalModal === 'function') return originalModal.apply(this, args)
  }
  api.setState({
    openDrawer: wrapped,
    ...(typeof originalClose === 'function' ? { closeDrawer: wrappedClose } : {}),
    ...(typeof originalModal === 'function' ? { openModal: wrappedModal } : {}),
  })
  return () => {
    if (api.getState?.()?.openDrawer === wrapped) api.setState?.({ openDrawer: original })
    if (api.getState?.()?.closeDrawer === wrappedClose) api.setState?.({ closeDrawer: originalClose })
    if (api.getState?.()?.openModal === wrappedModal) api.setState?.({ openModal: originalModal })
  }
}
