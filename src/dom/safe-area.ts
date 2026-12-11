// Top edge that Canvas surfaces must stay below.
//
// Lumiverse publishes `--app-interactive-safe-top` (theme/reset.css): the
// phone's safe-area inset, the PWA window-controls overlay, or the 36px title
// bar the desktop app (Tauri) draws over the page. The title bar paints above
// Canvas's strips (z-index 12000 vs 10000), so a plain safe-area inset left
// the top of Canvas's strips and drawers under it. Lumiverse builds without
// the variable fall back to the plain inset.

export const SAFE_TOP = 'var(--app-interactive-safe-top, env(safe-area-inset-top, 0px))'

/** The safe top edge in viewport pixels, for JS placement (menus). */
export function safeTopPx(): number {
  if (typeof document === 'undefined' || !document.body) return 0
  const probe = document.createElement('div')
  probe.style.cssText = `position:fixed;top:0;left:0;width:0;height:${SAFE_TOP};visibility:hidden;pointer-events:none`
  document.body.appendChild(probe)
  const h = probe.getBoundingClientRect().height
  probe.remove()
  return Number.isFinite(h) && h > 0 ? h : 0
}
