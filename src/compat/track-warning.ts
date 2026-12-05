// Ask the backend which Lumiverse is running, warn once when it is the other
// branch's Canvas build, and keep the warning in the settings panel.

import type { BackendCtx } from '../persist/backend-ctx'
import { CANVAS_TRACK, checkTrack, type HostVersionInfo, type TrackCheck } from './track'

const REPLY_TIMEOUT_MS = 10_000
const SEEN_KEY_PREFIX = 'canvas-track-warning:'

let _check: TrackCheck = { status: 'unknown' }
const _targets = new Set<HTMLElement>()

export function getTrackCheck(): TrackCheck {
  return _check
}

function paint(el: HTMLElement): void {
  const show = _check.status === 'mismatch'
  el.hidden = !show
  el.textContent = show && _check.status === 'mismatch' ? _check.message : ''
}

/** Fill a settings-panel element with the warning and keep it current. */
export function renderTrackWarning(el: HTMLElement): void {
  for (const t of Array.from(_targets)) if (!t.isConnected) _targets.delete(t)
  _targets.add(el)
  paint(el)
}

function seenKey(info: HostVersionInfo): string {
  return `${SEEN_KEY_PREFIX}${CANVAS_TRACK}:${info.branch ?? ''}:${info.backend ?? ''}`
}

function firstTimeSeen(info: HostVersionInfo): boolean {
  try {
    const key = seenKey(info)
    if (localStorage.getItem(key)) return false
    localStorage.setItem(key, '1')
    return true
  } catch {
    return true
  }
}

/** Start the check. Returns a cleanup that drops the reply listener. */
export function startTrackCheck(ctx: BackendCtx): () => void {
  let done = false
  let unsub: (() => void) | null = null
  const finish = () => {
    done = true
    unsub?.()
    unsub = null
  }
  unsub = ctx.onBackendMessage((payload) => {
    const msg = payload as { type?: string; info?: HostVersionInfo | null } | null
    if (done || !msg || msg.type !== 'HOST_VERSION') return
    finish()
    _check = checkTrack(msg.info ?? null)
    for (const el of _targets) paint(el)
    if (_check.status !== 'mismatch' || !msg.info) return
    console.warn(`[Canvas] ${_check.message}`)
    // The toast shows once per Lumiverse version and branch; the settings
    // panel keeps the warning for as long as the mismatch lasts.
    if (firstTimeSeen(msg.info)) ctx.sendToBackend({ type: 'SHOW_TRACK_WARNING', message: _check.message })
  })
  const timer = setTimeout(finish, REPLY_TIMEOUT_MS)
  ctx.sendToBackend({ type: 'GET_HOST_VERSION' })
  return () => {
    clearTimeout(timer)
    finish()
  }
}
