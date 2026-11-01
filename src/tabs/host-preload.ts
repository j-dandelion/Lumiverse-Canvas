/**
 * Warm a built-in drawer panel's lazy chunk without mounting it.
 *
 * Lumiverse spreads `useDrawerTabPreload` onto each real tab button
 * (pointerenter +100ms, pointerdown, focus → `preloadDrawerTab`). That
 * finishes the chunk before `ensureRegistryRoot`, so the Suspense fallback
 * (`DrawerPanelLoading`, hidden for 180ms) never paints on a normal click.
 *
 * Canvas owns the desktop surface: the host drawer is `pointer-events: none`,
 * and mirror / secondary / Start clicks do not fire the host's pointerdown.
 * `button.click()` does not either. Relay the host button's React props
 * instead of dispatching a PointerEvent (that bubbles into strip drag and
 * the long-press menu) and instead of `getBuiltInTabRoot` (that mounts the
 * panel and starts its data reads).
 *
 * An aria-hidden folder anchor omits the preload props. If every host button
 * for the id is an anchor, this no-ops — do not invent a mount to cover it.
 */
import { getFiberFromElement } from '../dom/fiber'
import { getMainSidebar } from '../dom/lumiverse'

export type HostDrawerTabIntent = 'enter' | 'leave' | 'down' | 'focus' | 'blur'

const PROP: Record<HostDrawerTabIntent, string> = {
  enter: 'onPointerEnter',
  leave: 'onPointerLeave',
  down: 'onPointerDown',
  focus: 'onFocus',
  blur: 'onBlur',
}

const WARMUP_ATTR = 'data-canvas-host-warmup'

function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value)
  return value.replace(/(["\\])/g, '\\$1')
}

function propsOf(button: Element): Record<string, unknown> | null {
  const fiber = getFiberFromElement(button) as {
    memoizedProps?: unknown
    pendingProps?: unknown
  } | null
  if (!fiber) return null
  const props = fiber.memoizedProps ?? fiber.pendingProps
  return props != null && typeof props === 'object' ? props as Record<string, unknown> : null
}

/** Invoke one host warmup prop. True when a handler ran. Never navigates. */
export function relayHostDrawerTabIntent(button: Element | null, intent: HostDrawerTabIntent): boolean {
  if (!button) return false
  const handler = propsOf(button)?.[PROP[intent]]
  if (typeof handler !== 'function') return false
  try {
    handler({
      pointerType: 'mouse',
      button: 0,
      isPrimary: true,
      target: button,
      currentTarget: button,
    })
    return true
  } catch {
    return false
  }
}

function idsToTry(tabId: string): string[] {
  const ids = tabId === 'ooc' || tabId === 'feedback' ? [tabId, 'council'] : [tabId]
  const stripped = tabId.replace(/:\d+$/, '')
  if (stripped !== tabId) ids.push(stripped)
  return ids
}

function hostButtonsForTab(tabId: string, preferred?: Element | null): Element[] {
  const out: Element[] = []
  const seen = new Set<Element>()
  const add = (button: Element | null | undefined) => {
    if (!button || seen.has(button)) return
    seen.add(button)
    out.push(button)
  }
  add(preferred ?? null)
  try {
    const sidebar = getMainSidebar()
    if (!sidebar || typeof sidebar.querySelectorAll !== 'function') return out
    for (const id of idsToTry(tabId)) {
      for (const button of Array.from(sidebar.querySelectorAll(
        `button[data-tab-id="${cssEscape(id)}"]`,
      ))) add(button)
    }
  } catch { /* stub DOM */ }
  return out
}

function warmFirst(tabId: string, intent: HostDrawerTabIntent, preferred?: Element | null): void {
  if (!tabId) return
  try {
    for (const button of hostButtonsForTab(tabId, preferred)) {
      if (relayHostDrawerTabIntent(button, intent)) return
    }
  } catch { /* warmup is optional */ }
}

/** Code-only warmup. Does not click, set the tab, or mount the panel. */
export function preloadHostDrawerTab(tabId: string, preferred?: Element | null): void {
  warmFirst(tabId, 'down', preferred)
}

export function warmHostDrawerTab(tabId: string, intent: HostDrawerTabIntent, preferred?: Element | null): void {
  warmFirst(tabId, intent, preferred)
}

/**
 * Pointer/focus warmup for a Canvas-owned button. Reads `data-tab-id` at
 * event time unless `tabIdFor` is supplied — Start-menu rows must not stamp
 * `data-tab-id` (document-wide tab queries would adopt them).
 * Does not stopPropagation; strip drag keeps the pointerdown.
 */
export function bindHostDrawerTabWarmup(button: HTMLElement, tabIdFor?: () => string | null): void {
  if (button.getAttribute(WARMUP_ATTR) === '1') return
  button.setAttribute(WARMUP_ATTR, '1')
  const id = () => tabIdFor?.() || button.getAttribute('data-tab-id') || ''
  button.addEventListener('pointerenter', (event) => {
    if ((event as PointerEvent).pointerType === 'touch') return
    warmHostDrawerTab(id(), 'enter')
  })
  button.addEventListener('pointerleave', () => {
    warmHostDrawerTab(id(), 'leave')
  })
  button.addEventListener('pointerdown', (event) => {
    const pe = event as PointerEvent
    if (pe.pointerType === 'touch' || pe.button !== 0 || pe.isPrimary === false) return
    warmHostDrawerTab(id(), 'down')
  })
  button.addEventListener('focus', () => {
    warmHostDrawerTab(id(), 'focus')
  })
  button.addEventListener('blur', () => {
    warmHostDrawerTab(id(), 'blur')
  })
}
