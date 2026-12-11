// Two-way sync between Canvas "Smoother chat centering" (`chatReflow`) and
// Lumiverse's "Center chat when the sidebar is open" (`centerChatWithSidebar`).
//
// - Canvas ON  → host ON, remembering the host's prior value.
// - Canvas OFF → host back to that prior value.
// - Host OFF   → Canvas OFF, remembering whether Canvas was on.
// - Host ON    → Canvas back ON if the host OFF had turned it off.
//
// Both "prior" values persist in CanvasSettings so the revert survives a
// reload. Loops are prevented two ways: a host write we made is ignored when
// its echo arrives, and Canvas writes made in response to the host do not
// write back to the host.
//
// Dependencies are injected so the state machine is unit-testable without a
// host store; `createHostCenterSync()` wires the real ones.

import type { CanvasSettings } from '../types'
import type { FullCanvasSettings } from '../settings/state'

export interface HostCenterSyncDeps {
  readHost(): boolean | null
  writeHost(value: boolean): void
  subscribeHost(onChange: (value: boolean) => void): () => void
  getSettings(): FullCanvasSettings
  setSettings(patch: Partial<CanvasSettings>): void
  now?(): number
  /** Run work after the current settings-apply pass (tests pass a sync runner). */
  defer?(fn: () => void): void
  /**
   * R2-3c: when readHost() is null at boot (the host has not loaded its
   * settings yet), call `onReady` once it can read the real value. Returns a
   * cancel function.
   */
  whenHostReady?(onReady: (value: boolean) => void): () => void
}

export interface HostCenterSync {
  /** Attach the host watcher and reconcile the two settings at boot. */
  start(): () => void
  /** Call when Canvas `chatReflow` changed (feature apply). */
  onCanvasChange(prev: boolean, next: boolean): void
  /** Disable/teardown: put the host back to its pre-Canvas value. */
  revertHostForTeardown(): void
}

const ECHO_MS = 1500

export function createHostCenterSync(deps: HostCenterSyncDeps): HostCenterSync {
  const now = deps.now ?? (() => Date.now())
  const defer = deps.defer ?? ((fn: () => void) => queueMicrotask(fn))
  let pendingEcho: { value: boolean; expiresAt: number } | null = null
  let fromHost = false

  const writeHost = (value: boolean) => {
    if (deps.readHost() === value) return
    pendingEcho = { value, expiresAt: now() + ECHO_MS }
    deps.writeHost(value)
  }

  const setFromHost = (patch: Partial<CanvasSettings>) => {
    fromHost = true
    try { deps.setSettings(patch) } finally { fromHost = false }
  }

  const onHostChange = (value: boolean) => {
    if (pendingEcho && pendingEcho.value === value && now() <= pendingEcho.expiresAt) {
      pendingEcho = null
      return
    }
    pendingEcho = null
    const s = deps.getSettings()
    if (!value) {
      // Host ON → OFF: Canvas follows, remembering its own state.
      const prior = !!s.chatReflow
      setFromHost({
        chatReflowBeforeHostCenterOff: prior,
        hostCenterChatBeforeReflow: null,
        ...(prior ? { chatReflow: false } : {}),
      })
      return
    }
    // Host OFF → ON: restore Canvas if the host OFF turned it off.
    const restore = s.chatReflowBeforeHostCenterOff
    if (typeof restore !== 'boolean') return
    if (restore && !s.chatReflow) {
      // The host was already ON when Canvas came back, so turning Canvas
      // off later leaves the host ON.
      setFromHost({ chatReflowBeforeHostCenterOff: null, hostCenterChatBeforeReflow: true, chatReflow: true })
    } else {
      setFromHost({ chatReflowBeforeHostCenterOff: null })
    }
  }

  return {
    start() {
      const stop = deps.subscribeHost(onHostChange)
      const reconcileAtBoot = (host: boolean) => {
        const s = deps.getSettings()
        if (s.chatReflow) {
          if (typeof s.hostCenterChatBeforeReflow !== 'boolean') {
            // First boot with chatReflow on (or legacy settings): adopt now.
            deps.setSettings({ hostCenterChatBeforeReflow: host })
            writeHost(true)
          } else if (!host) {
            if (s.hostCenterChatBeforeReflow === false) {
              // Host is at the value Canvas recorded (e.g. reverted on a
              // Canvas disable): re-apply.
              writeHost(true)
            } else {
              // The host was ON under Canvas and has since been turned OFF
              // outside Canvas: follow it, as a live host OFF would.
              setFromHost({ chatReflowBeforeHostCenterOff: true, hostCenterChatBeforeReflow: null, chatReflow: false })
            }
          }
        } else if (host && typeof s.chatReflowBeforeHostCenterOff === 'boolean') {
          // R2-3a: a host OFF turned Canvas off, and the host was turned back
          // ON while no page was open. Do what a live host ON would do.
          onHostChange(true)
        }
      }
      const host = deps.readHost()
      if (host !== null) {
        reconcileAtBoot(host)
        return stop
      }
      const cancelReady = deps.whenHostReady?.(reconcileAtBoot) ?? (() => {})
      return () => { cancelReady(); stop() }
    },

    onCanvasChange(prev, next) {
      // Checked synchronously: a Canvas change made in response to the host
      // must not write back. The work itself is deferred so it never calls
      // setSettings from inside the settings-apply pass that reported it.
      if (fromHost || prev === next) return
      defer(() => {
      const s = deps.getSettings()
      if (s.chatReflow !== next) return
      if (next) {
        const prior = deps.readHost()
        deps.setSettings({ hostCenterChatBeforeReflow: prior ?? false, chatReflowBeforeHostCenterOff: null })
        writeHost(true)
      } else {
        const prior = s.hostCenterChatBeforeReflow
        deps.setSettings({ hostCenterChatBeforeReflow: null, chatReflowBeforeHostCenterOff: null })
        if (typeof prior === 'boolean') writeHost(prior)
      }
      })
    },

    revertHostForTeardown() {
      const s = deps.getSettings()
      if (s.chatReflow && typeof s.hostCenterChatBeforeReflow === 'boolean') writeHost(s.hostCenterChatBeforeReflow)
    },
  }
}
