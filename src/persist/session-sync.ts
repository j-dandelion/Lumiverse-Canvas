// R2-5: keep two open pages of one account from overwriting each other.
//
// Each page has its own SESSION_ID and remembers the layout revision it last
// loaded or wrote. Layout saves carry that revision, and the backend refuses
// a save whose revision is no longer on disk (another page changed it). A
// refused save makes this page stale: it stops writing the layout and asks
// the person to reload. Other pages are not told about every write, because
// a page that boots can write a passing state and then the same bytes back.

import { uuidV4FromRandomValues } from '../dom/new-id'

export const SESSION_ID = uuidV4FromRandomValues()

let _layoutRev: string | null = null
let _stale = false
let _notice: HTMLElement | null = null

export function getLayoutRev(): string | null { return _layoutRev }
export function setLayoutRev(rev: unknown): void {
  if (typeof rev === 'string') _layoutRev = rev
}
export function isSessionStale(): boolean { return _stale }

export function markSessionStale(reason: string): void {
  if (_stale) return
  _stale = true
  // eslint-disable-next-line no-console
  console.warn(`[canvas] layout changed in another window (${reason}); this page stops saving the layout until it reloads`)
  showStaleNotice()
}

function showStaleNotice(): void {
  if (typeof document === 'undefined' || !document.body || _notice) return
  const box = document.createElement('div')
  box.className = 'canvas-session-stale-notice'
  box.setAttribute('role', 'alert')
  box.style.cssText = [
    'position:fixed', 'left:50%', 'bottom:16px', 'transform:translateX(-50%)',
    'z-index:2147483000', 'display:flex', 'gap:12px', 'align-items:center',
    'max-width:calc(100vw - 32px)', 'padding:10px 14px', 'border-radius:10px',
    'background:rgba(20,20,24,0.95)', 'color:#fff', 'font:13px/1.4 system-ui,sans-serif',
    'box-shadow:0 6px 24px rgba(0,0,0,0.35)',
  ].join(';')
  const text = document.createElement('span')
  text.textContent = 'Canvas layout changed in another window. Reload to see it; changes made here are not saved until you do.'
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.textContent = 'Reload'
  btn.style.cssText = 'flex:none;padding:4px 12px;border-radius:6px;border:0;background:#fff;color:#111;font:inherit;cursor:pointer'
  btn.addEventListener('click', () => { location.reload() })
  box.append(text, btn)
  document.body.appendChild(box)
  _notice = box
}

/** Teardown for the stale notice. */
export function bindSessionSync(): () => void {
  return () => {
    _notice?.remove()
    _notice = null
  }
}

export function __resetSessionSyncForTest(): void {
  _layoutRev = null
  _stale = false
  _notice?.remove()
  _notice = null
}
