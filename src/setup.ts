// Canvas extension orchestrator.
//
// setup(ctx) is the Spindle loader's entry point — it wires every feature
// into the host, hydrates the persisted layout, and returns the teardown
// to run when the extension is disabled.
//
// The feature-specific wiring lives in `features/registry.ts`. This file
// is the orchestrator: it knows the lifecycle (init → load → mount → apply),
// not the features. Adding a new setting is a one-liner in registry.ts.
//
// Order matters here:
//   1. setBackendCtx — must run before any *Layout call.
//   2. Unconditional unload flush + style cleanup registrations.
//   3. mountSettingsPanel — must come before applySettings can be called
//      on a runtime settings change (it captures the ctx for the live-apply
//      dispatch path).
//   4. feature init() — runs after hydrateSettings, before mount. Injects
//      disable-CSS for inverted features (e.g. shadows when off) so the
//      visual state is correct on first paint.
//   5. loadLayoutFromDisk + loadSettingsFromDisk — separate IPC roundtrips
//      for the split layout/settings repos. Hydrates settings, installs
//      the debug escape hatch, and conditionally mounts every gated
//      feature via feature.mount().
//   6. applyMainDrawer + owned model bootstrap — restore the persisted state.
//
// The Phase 3 (finding #13) ordering — load the layout BEFORE mounting the
// secondary sidebar — is what makes the drawer render at the right width on
// first paint (no 68px sliver, no 500ms flicker).
//
// Tab-assignment persistence is always-on (built-in). The
// persistTabAssignments setting was removed — secondary tab assignments
// (+ activeTabId) are always saved and restored.

import { sweepCanvasDom } from './lifecycle/dom-sweep'
import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { clearSettingsPanelContext, mountSettingsPanel } from './settings/panel'
import { getBackendCtx, setBackendCtx, CANVAS_VERSION } from './persist/backend-ctx'
import { startTrackCheck } from './compat/track-warning'
import { applyMainDrawer } from './layout/main-restore'
import { flushPendingSaves, cancelLayoutSave, cancelLoadSavedLayout } from './persist/layout-load'
import { loadLayoutFromDisk, armLayoutRepo, setLayoutRepoBackendCtx, disarmLayoutRepo, bindLayoutSaveResultBridge } from './persist/layout-repo'
import { bindSessionSync } from './persist/session-sync'
import { loadSettingsFromDisk, armSettingsRepo, setSettingsRepoBackendCtx, disarmSettingsRepo, bindSettingsSaveResultBridge } from './persist/settings-repo'
import {
  setHostBridgeContext,
  ensureUiPanelsPermission,
} from './dom/host-bridge'
import { tagMainSidebarButtons } from './chat/tag-buttons'
import { showAllMainTabButtons } from './tabs/buttons'
import {
  getSettings, setLastLoadedLayout, refreshSettingsPanel, hydrateSettings,
  setMobileViewportActive,
} from './settings/state'
import { FEATURES, alwaysCleanups } from './features/registry'
import { cancelModeReveal } from './settings/mode-reveal'
import { registerCleanup, cleanupAll } from './sidebar/cleanup'
import { returnHiddenTabsToHost, startHostHiddenAdoption } from './tabs/adopt-host-hidden'
import { startMainDrawerPersistence, stopMainDrawerPersistence, beginMainDrawerRestoreGuard, unsuppressMainDrawer } from './sidebar/main-persist'
import { isMobileViewport, startMobileExclusion } from './sidebar/mobile-exclusion'
import { startSideChangeWatcher } from './sidebar/drawer-sync'
import { drawerObserver } from './sidebar/drawer-observer'
import { initSecondaryDrawer, teardownSecondaryDrawer } from './sidebar/secondary-drawer'
import { startGhostTabSweeper } from './tabs/ghost-tabs'
import { clearTabListPosition } from './sidebar/tab-position'
import { teardownMainMirror } from './sidebar/main-mirror-drawer'
import { startContextMenuListener, stopContextMenuListener } from './context-menu'
import { setDebug, dlog, dwarn } from './debug/log'
import { bootStep, bootError, bootWarn, armBootWatchdog } from './debug/boot-diag'
import { logPersistLoad, plog, syncPersistDebugToBackend } from './debug/persist-debug'
import { installDebugEscapeHatch } from './debug/fiber-scan'
import { startConfigureTabsIntercept, stopConfigureTabsIntercept } from './tabs/configure-intercept'
import { clearChatMargins, clearWelcomeReflow } from './chat/reflow'
import { startWeaverLane } from './modals/weaver-lane'
import { LumiverseHost } from './host/lumiverse/implementation'
import {
  bootstrapFromLayout,
  bootPlacementDone,
  shutdown as shutdownCore,
} from './recon/dispatch'
import {
  beginLifecycle,
  currentLifecycleGeneration,
  endLifecycle,
} from './lifecycle/instance'
import {
  cancelScheduledHiddenTabsSync,
  resetCanvasHiddenTabIds,
} from './tabs/hidden-tabs'

export function setup(ctx: SpindleFrontendContext) {
  const generation = beginLifecycle()
  bootStep(`setup-start gen=${generation}`)
  // Stall watchdog: if the load chain never settles (e.g. backend IPC
  // requests dropped while the transport was not ready), dump the boot
  // timeline loudly so the failure is diagnosable from the console.
  // Cancelled when setup reaches a terminal step.
  const cancelBootWatchdog = armBootWatchdog(() => {
    if (generation === currentLifecycleGeneration()) {
      // only the current generation reports a stall
      bootError(`setup-stall gen=${generation}`, new Error('boot did not finish in time'))
    }
  })
  dlog(`start gen=${generation}`)
  // Cancel the previous instance's IPC listener before its global cancel
  // handle can be overwritten by this instance's load.
  // The legacy loader is no longer used by setup, but cancel any in-flight
  // compatibility call before replacing the shared backend context.
  cancelLoadSavedLayout({ preserveGuard: true })
  // A host update normally tears down the old bundle first, but do not depend
  // on that ordering. This also clears a partially mounted prior instance.
  cleanupAll()
  setBackendCtx(ctx)
  // Wire both persistence repos to the same backend context.
  setLayoutRepoBackendCtx(ctx)
  setSettingsRepoBackendCtx(ctx)
  // Bridge SAVE_*_RESULT messages so each save promise correlates with
  // its matching backend ack (or error). Tear down on cleanup.
  const unsubLayoutSaveResults = bindLayoutSaveResultBridge()
  const unsubSettingsSaveResults = bindSettingsSaveResultBridge()
  const unsubSessionSync = bindSessionSync()
  registerCleanup(() => { unsubLayoutSaveResults(); unsubSettingsSaveResults(); unsubSessionSync() })
  // Warn when this Canvas build runs against the other Lumiverse branch.
  registerCleanup(startTrackCheck(ctx))
  // Host never assigns window.spindle — wire the setup context so
  // getHostBridge() can reach ui / containers (built-in tab moves).
  setHostBridgeContext(ctx)
  syncPersistDebugToBackend((msg) => ctx.sendToBackend(msg))
  plog(`setup start gen=${generation}`)
  let active = true
  const isCurrent = () => active && generation === currentLifecycleGeneration()

  // Hide host main (and later main-mirror) immediately — do not wait for
  // LOAD_LAYOUT. Host defaults the open drawer to "profile"; without this
  // the default paints for the whole IPC round-trip.
  beginMainDrawerRestoreGuard()
  // S1 FIFO fix: the main mirror shell is Canvas-owned unconditionally on
  // desktop, so its teardown must run BEFORE unsuppressMainDrawer in the
  // FIFO chain — otherwise disable lifts the restore guard while
  // panelContent is still parked in the shell (one frame of blank host
  // drawer). cleanupAll runs in registration order.
  registerCleanup(() => {
    try {
      teardownMainMirror()
    } catch (err) {
      dwarn('teardownMainMirror on disable failed:', err)
    }
  })
  // S5 vanilla seam: restore every Canvas-hidden host main tab button
  // (secondary-assignment hides + canvas-hidden hides — both Canvas-owned
  // inline writers) BEFORE the restore guard lifts, so the vanilla drawer
  // reappears complete. §6 teardown checklist "showMainTabButton all".
  registerCleanup(() => {
    try {
      showAllMainTabButtons()
    } catch (err) {
      dwarn('showAllMainTabButtons on disable failed:', err)
    }
  })
  // A hot extension replacement can happen before the async layout load
  // finishes. Always lift the guard when the old bundle is torn down.
  registerCleanup(unsuppressMainDrawer)
  registerCleanup(cancelModeReveal)
  // LUMI-21: the Canvas-owned hidden list is module-level and must not
  // survive an off→on toggle — a re-enabled session re-seeds from the
  // hydrated layout instead of inheriting the disabled session's set.
  // Registered here so cleanupAll (teardown AND next-boot's stale-instance
  // sweep) clears it before hydrate re-seeds.
  // Give Lumiverse back the tabs Canvas hides before the list is reset, so
  // turning Canvas off does not reveal them (adopt-host-hidden.ts).
  registerCleanup(() => returnHiddenTabsToHost({
    unhideVanillaTabs: () => !!getSettings().unhideVanillaTabs,
  }))
  registerCleanup(resetCanvasHiddenTabIds)
  // LUMI-21: the tab-register observer re-arms the hidden-sync debounce
  // DURING teardown (restoreHostContent re-registers host tabs); this
  // cancel runs later in the FIFO chain so the timer cannot fire
  // post-teardown and re-hide the vanilla strip. Must stay AFTER the
  // teardownMainMirror + restoreHostContent registrations above.
  registerCleanup(cancelScheduledHiddenTabsSync)
  // NOTE (2026-09-12 teardown fix): the host-bridge context must stay alive
  // through the WHOLE cleanup chain — feature teardowns (notably
  // tearDownSecondarySidebar) use ctx.ui to move built-in tabs back to the
  // host drawer and classify built-in vs extension roots. It is cleared at
  // the END of the returned teardown, after cleanupAll(). An early clear here
  // ran before those teardowns and left built-in tabLocations pointing at the
  // removed secondary container → the vanilla drawer returned with an empty
  // tab strip.

  // Force-flush any pending debounced save before the page unloads.
  // Without these, a settings change made <100ms before close is lost.
  // Listeners are registered immediately (before the async
  // loadLayoutFromDisk window) so a close-during-hydration still forces
  // a flush of whatever
  // debounced timer is armed at that moment.
  // Force-flush any pending debounced save before the page unloads.
  const flushOnUnload = () => {
    try {
      flushPendingSaves()
    } catch (err) { dwarn('flushPendingSaves on unload failed:', err) }
  }
  window.addEventListener('pagehide', flushOnUnload)
  window.addEventListener('beforeunload', flushOnUnload)
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') flushOnUnload()
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  registerCleanup(() => {
    window.removeEventListener('pagehide', flushOnUnload)
    window.removeEventListener('beforeunload', flushOnUnload)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  // Extension updates call the old setup teardown without a page unload. Flush
  // here as well; page lifecycle events are not guaranteed during hot reload.
  registerCleanup(() => {
    try { flushPendingSaves() } catch (err) { dwarn('flushPendingSaves on teardown failed:', err) }
  })

  // Clean up injected <style> elements on teardown. Without these,
  // the styles persist in <head> after disable — orphaned but inert.
  registerCleanup(() => {
    document.getElementById('canvas-ux-context-menu-styles')?.remove()
    document.getElementById('canvas-os-start-menu-styles')?.remove()
    document.getElementById('sidebar-ux-reflow')?.remove()
    // The reflow sheet owns margins + the chat-shadow attr on the host chat
    // element; removing the sheet alone would leave both stranded.
    clearChatMargins()
    clearWelcomeReflow()
    document.getElementById('canvas-ux-secondary-mobile')?.remove()
    document.getElementById('sidebar-ux-shadow-disable-desktop')?.remove()
    document.getElementById('sidebar-ux-shadow-disable-mobile')?.remove()
    // S8: horizontal strip chrome (injected by drawer-location init).
    document.getElementById('sidebar-ux-location-horizontal')?.remove()
  })

  // Cancel any pending debounced layout save on teardown so the timer
  // doesn't fire after _backendCtx is nulled.
  registerCleanup(cancelLayoutSave)

  // Mount the settings panel immediately. The host may not be in the DOM yet
  // (the user hasn't opened Settings → Extensions), but ctx.ui.mount sets up
  // a MutationObserver that reparents the host as soon as it appears.
  mountSettingsPanel(ctx)

  // Always-on teardowns: toast surface and the
  // the slash runtime. These fire on extension disable regardless of the
  // user's current toggle state (e.g. even if slash was never mounted,
  // its alwaysCleanup is a no-op, but the toast + interval are real).
  for (const teardown of alwaysCleanups()) {
    registerCleanup(teardown)
  }

  // Load the split repositories before mounting the secondary sidebar so its
  // initial position matches the saved state on first paint. Each repository
  // owns its load status and write fence; an error in one file must not make
  // the other file look empty or arm its save path.
  Promise.all([
    loadLayoutFromDisk().catch((err) => {
      dwarn('Canvas: loadLayoutFromDisk failed:', err)
      return { status: 'error' as const, reason: String(err) }
    }),
    loadSettingsFromDisk().catch((err) => {
      dwarn('Canvas: loadSettingsFromDisk failed:', err)
      return { status: 'error' as const, reason: String(err) }
    }),
  ]).then(async ([layoutResult, settingsResult]) => {
    dlog(`load resolved gen=${generation} layoutStatus=${layoutResult.status} settingsStatus=${settingsResult.status}`)
    bootStep(`loads-resolved gen=${generation}`, `layout=${layoutResult.status} settings=${settingsResult.status}`)
    if (!isCurrent()) {
      plog(`setup load ignored stale gen=${generation} current=${currentLifecycleGeneration()}`)
      cancelBootWatchdog()
      return
    }

    // Arm the write fence: layout repo on ok or empty, settings repo similarly.
    // An error load means the file is corrupt — never arm, never write.
    if (settingsResult.status === 'ok' || settingsResult.status === 'empty') {
      armSettingsRepo()
    } else {
      dwarn(`Canvas: settings load ${settingsResult.status}: ${(settingsResult as any).reason ?? 'unknown'}`)
    }
    if (layoutResult.status === 'ok' || layoutResult.status === 'empty') {
      armLayoutRepo()
    } else {
      dwarn(`Canvas: layout load ${layoutResult.status}: ${(layoutResult as any).reason ?? 'unknown'}`)
    }
    const layout = layoutResult.status === 'ok' ? layoutResult.data : null

    // Version check: if the layout was saved by a different Canvas version,
    // the user is running a stale frontend bundle. Log a warning so they
    // know to hard-refresh. This is a visibility mechanism, not auto-reload.
    if (layout?.version && layout.version !== CANVAS_VERSION) {
      dwarn(
        `Layout was saved by v${layout.version}, running v${CANVAS_VERSION}. ` +
        `Hard-refresh (Ctrl+F5) to load the updated extension.`
      )
    }
    // Hydrate settings from the settings payload. Defaults filled by
    // mergeCanvasSettings.
    const settingsPayload = settingsResult.status === 'ok' ? settingsResult.data : null
    // Seed settings-state's viewport constraint before hydration so restored
    // Sides can resolve to the remembered horizontal mode before drawer init.
    setMobileViewportActive(isMobileViewport())
    hydrateSettings(settingsPayload?.settings ?? null)
    setDebug(getSettings().debugMode)
    setLastLoadedLayout(layout)
    // Recover the persisted single/dual mode-layout profiles so a mode switch
    // later restores the OTHER mode's layout (survives reloads).
    try {
      const { hydrateModeLayoutSlots } = await import('./settings/state')
      hydrateModeLayoutSlots(layout)
    } catch { /* non-fatal */ }
    logPersistLoad('hydrate', {
      layout: layout ?? null,
      generation,
      reason: layout == null ? 'null-layout→defaults' : 'from-disk',
    })
    if (layout == null) {
      plog(`hydrate applied in-memory defaults (disk layout was null)`)
    }
    bootStep(`hydrate gen=${generation}`, layout == null ? 'in-memory defaults (layout was null)' : 'from-disk')

    // Layout hydration is authoritative. The layout repo was loaded above,
    // so there is no second legacy LOAD_LAYOUT request here.
    // Canvas-owned Configure hide (layout.hiddenTabIds) — host DB often never
    // persisted drawerSettings.hiddenTabIds for builtins. Hydrate before
    // owned-model sync so secondary/mirror re-apply after hard refresh.
    try {
      const { hydrateCanvasHiddenFromLayout } = await import('./tabs/hidden-tabs')
      hydrateCanvasHiddenFromLayout(layout)
    } catch {
      // non-fatal
    }
    // The settings panel was mounted earlier in setup() with the default
    // getSettings(). Now that we've hydrated from the saved layout, re-render
    // the panel so the toggles reflect the loaded values rather than the
    // defaults baked in at mount time. refreshSettingsPanel (in
    // settings/state.ts) fires the closure registered by mountSettingsPanel.
    refreshSettingsPanel()

    if (getSettings().debugMode) installDebugEscapeHatch()

    // ui_panels is required for built-in tab mobility (getBuiltInTabRoot +
    // requestTabLocation). Declared in spindle.json; request if not yet
    // granted (e.g. upgrade from a empty-permissions install).
    try {
      const ok = await ensureUiPanelsPermission()
      if (!ok) {
        dwarn(
          'Canvas: ui_panels permission not granted — built-in tab moves to ' +
          'the second drawer will fail until the user grants panel access.',
        )
      }
    } catch (err) {
      dwarn('Canvas: ensureUiPanelsPermission failed:', err)
    }
    if (!isCurrent()) return

    // Hide host main + main-mirror before feature mounts (taskbar mode can
    // open the mirror with the host default "profile" tab). Lifted after
    // applyMainDrawer activates the persisted primary.tabId.
    beginMainDrawerRestoreGuard()

    // Run feature init() hooks. These run after hydrateSettings so they
    // can read the persisted toggle state, but before mount() so they
    // can inject CSS (e.g. shadow-disable) that must be present on the
    // first paint regardless of the feature's mount gate.
    for (const feature of FEATURES) {
      if (!isCurrent()) return
      feature.init?.(ctx)
    }

    // Mount every feature whose setting is currently truthy. The feature
    // owns its own mount logic; the orchestrator just runs them in order
    // and collects teardowns. Sub-features (resize handles, side-change
    // watcher, etc.) are gated at their own mount sites rather than via
    // the master toggle, so a non-master-gated sub-feature is a one-liner
    // addition to the registry.
    for (const feature of FEATURES) {
      if (!isCurrent()) return
      if (!feature.mount) continue
      // S1: unconditional features (main-drawer ownership) mount even when
      // their setting is falsy — they self-gate their chrome internally.
      if (!feature.unconditional && !getSettings()[feature.id]) continue
      dlog(`mounting feature ${String(feature.id)}`)
      const teardown = feature.mount(ctx, layout)
      if (typeof teardown === 'function') registerCleanup(teardown)
      dlog(`mounted feature ${String(feature.id)}`)
    }
    dlog(`all features mounted`)
    bootStep(`features-mounted gen=${generation}`)

    // Side-change watcher runs unconditionally (no longer gated behind
    // the autoMirrorOnSideSwap setting). drawer-sync.ts:200 already registers
    // stopSideChangeWatcher with the cleanup chain.
    dlog(`startSideChangeWatcher`)
    startSideChangeWatcher()
    dlog(`startSideChangeWatcher done`)

    // Main-drawer persistence runs whenever the master toggle is on,
    // independent of resizeSidebars — the open/close watcher (via
    // spindle.ui.onDrawerChange) captures state even when Canvas isn't
    // mounting its own resize handle. Stops on teardown.
    dlog(`startMainDrawerPersistence`)
    startMainDrawerPersistence()
    dlog(`startMainDrawerPersistence done`)
    registerCleanup(stopMainDrawerPersistence)
    // Mobile exclusion: mutual exclusion + viewport-cross detection
    dlog(`startMobileExclusion`)
    registerCleanup(startMobileExclusion(setMobileViewportActive))
    dlog(`startMobileExclusion done`)
    // Wire DrawerObserver to handle tab registration/unregistration
    dlog(`drawerObserver.onTabRegistered`)
    drawerObserver.onTabRegistered(() => {
      tagMainSidebarButtons()
      // Late extension tabs re-register with a new :N suffix. Heal hidden
      // ids (Canvas bridge copy) and re-apply to secondary/mirror so
      // Configure hide still sticks after hard refresh. S2: no host
      // write-back — the model owns hidden. Debounced: many tabs register
      // in a burst at boot.
      void import('./tabs/hidden-tabs').then((m) => {
        m.scheduleSyncHiddenTabsFromHost({
          unhideHostTabs: getSettings().unhideVanillaTabs,
        })
      }).catch(() => { /* ignore */ })
      // When a new tab button appears (late extension registration), refresh
      // the open Configure Tabs modal so the user sees the new tab immediately
      // rather than needing to close + reopen. No-op when modal is closed.
      void import('./tabs/configure-modal').then((m) => {
        m.refreshConfigureDraftFromLive()
      }).catch(() => { /* ignore */ })
    })
    dlog(`drawerObserver.start`)
    drawerObserver.start()
    dlog(`drawerObserver.start done`)
    // Tabs hidden in Lumiverse before Canvas was on never render a button,
    // so Canvas could not list them. Move that list into Canvas's own.
    registerCleanup(startHostHiddenAdoption({
      unhideVanillaTabs: () => !!getSettings().unhideVanillaTabs,
    }))
    // Initialize the SecondaryDrawer state machine after DrawerObserver is
    // running. This wires up tab unregistration cleanup and prepares the
    // state machine for assignToSecondary / unassignFromSecondary calls.
    dlog(`initSecondaryDrawer`)
    initSecondaryDrawer(ctx)
    dlog(`initSecondaryDrawer done`)
    // Ghost-tab sweeper (LUMI-29): an extension turned off drops its tab
    // from the owned model (observe()'s ghost grace); this removes the dead
    // Canvas-owned secondary strip button the model-driven surfaces cannot
    // reach. Runs on model commits; stopped with the lifecycle.
    registerCleanup(startGhostTabSweeper())
    // Context menu is always on for now (no panel toggle). Could become a
    // setting later if requested.
    dlog(`startContextMenuListener`)
    startContextMenuListener()
    dlog(`startContextMenuListener done`)
    registerCleanup(stopContextMenuListener)

    // Configure Tabs intercept is always on while Canvas is loaded, so
    // right-click → "Configure tabs" routes to Canvas's modal regardless
    // of second-drawer state. This lets users enable the second drawer
    // from the footer toggle inside the modal.
    dlog(`startConfigureTabsIntercept`)
    startConfigureTabsIntercept()
    dlog(`startConfigureTabsIntercept done`)
    registerCleanup(stopConfigureTabsIntercept)

    // Tab-list drag-and-drop is settings-gated (dragAndDropDrawerTabs feature;
    // toggle-only since S7). Mounted via FEATURES when enabled.

    // Weaver Studio content-lane containment is always on while Canvas is
    // loaded, independent of chatReflow setting. It constrains the weaver
    // dialog to the visible content lane between drawer/strip insets.
    dlog(`startWeaverLane`)
    registerCleanup(startWeaverLane())
    dlog(`startWeaverLane done`)

    // Drawer overhaul cleanup: tear down the SecondaryDrawer state machine
    // on extension disable.
    // LUMI-21 residual (2026-09-28 member report): teardownSecondarySidebar
    // (via applyTabListPin(false) → unpinTabList → applyTabListPosition)
    // re-writes `flex-direction: row-reverse` INLINE on the HOST main drawer
    // — AFTER alwaysCleanups' clearTabListPosition ran earlier in the FIFO
    // (this registration is later, so its teardown runs later). The vanilla
    // drawer came back with the strip displaced to the outer edge
    // (drawerInline 'flex-direction: row-reverse;', sidebarRect.x 1020→1384).
    // Strip the positional writes immediately after the last writer.
    registerCleanup(() => {
      teardownSecondaryDrawer()
      clearTabListPosition()
    })

    // The owned model is the sole tab placement/ordering state owner.
    dlog(`new LumiverseHost`)
    const coreHost = new LumiverseHost()
    // Wrap in try/catch: a synchronous throw from bootstrapFromLayout
    // (e.g. a malformed layout) would otherwise leave all the
    // registerCleanup handlers above registered but unrun, leaking
    // observers and state on extension disable.
    try {
      dlog(`bootstrapFromLayout:start`)
      const organization = await import('./tabs/native-organization')
      if (!isCurrent()) return
      const organizationLayout = organization.adoptNativeOrganization(layout, coreHost)
      bootstrapFromLayout(organizationLayout, coreHost, CANVAS_VERSION)
      registerCleanup(organization.keepNativeDisableProjection(coreHost))
      const folders = await import('./tabs/folder-ui')
      if (!isCurrent()) return
      registerCleanup(folders.mountFolders())
      dlog(`bootstrapFromLayout:returned (async reconcile still in flight)`)
      bootStep(`bootstrap gen=${generation}`)
    } catch (bootstrapErr) {
      dlog(`bootstrapFromLayout:threw`, bootstrapErr)
      bootError(`bootstrapFromLayout gen=${generation}`, bootstrapErr)
      dwarn('Canvas: bootstrapFromLayout threw synchronously:', bootstrapErr)
      throw bootstrapErr
    }

    // Model now exists: unlock model-gated panel controls (Main drawer side)
    // and re-apply location chrome — the boot feature-mount pass ran before
    // the mirror gear was rendered (H3/M1 2026-09-19).
    try {
      const { reconcileChromeLocations } = await import('./os/chrome-locations')
      reconcileChromeLocations()
    } catch { /* chrome module unavailable in some harnesses */ }
    refreshSettingsPanel()

    // dispatch.shutdown() must run first so _unsubscribeWorldChanged fires
    // before the host's observers are torn down — otherwise a late
    // onWorldChanged callback could enqueue a syncFromHost against a
    // torn-down host.
    registerCleanup(() => {
      shutdownCore()
      coreHost.shutdown()
    })

    // LUMI-21 residual: the FIFO chain's LAST positional word. Registered
    // after every teardown that can write inline positional styles on the
    // HOST drawer elements (teardownMainMirror's unpin, teardownSecondary
    // Sidebar → applyTabListPin(false) → unpinTabList → applyTabListPosition
    // — the traced re-writer). alwaysCleanups' clearTabListPosition runs
    // EARLY (registered before the feature teardowns) and loses to any of
    // those writers; this one runs after all of them so the off-state DOM
    // byte-matches the vanilla baseline (empty drawerInline, strip at the
    // vanilla edge). Pure DOM + idempotent — safe to run while the
    // lifecycle is inactive and alongside the adjacent-writer clear in the
    // teardownSecondaryDrawer registration above.
    registerCleanup(clearTabListPosition)

    // Restore drawer geometry separately. Tab placement, order, hidden state,
    // active tabs, and drawer metadata are restored by the owned model above.
    // Reveal serialization (2026-09): the boot placement pass force-activates
    // each secondary builtin in the host main drawer (lazy panel-data load)
    // while placing it — if the main drawer is revealed mid-pass, every
    // activation flashes that panel in the open mirror. Let the pass + the
    // primary re-assert settle first (capped — a pathological pass must not
    // stall the restore guard's 3s fail-forward) so the drawer appears once
    // with its final content.
    try {
      await Promise.race([
        bootPlacementDone(),
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ])
    } catch { /* non-fatal */ }
    // L1 (2026-09-23): a newer setup() may have superseded this generation
    // while placement ran (or during the dynamic import below). Without
    // this gate a stale generation can still plan/apply mode recovery on
    // the old layout.
    if (!isCurrent()) {
      dlog(`setup():.then superseded before mode-recovery gen=${generation}`)
      return
    }
    dlog(`applyMainDrawer:pre`)
    const s = getSettings()
    const facetOpen = !!s.persistDrawerOpenState
    const facetWidth = !!s.persistDrawerWidth
    // Boot recovery (plan C / R2-4): decide FIRST, then apply — exactly ONE
    // main-drawer restore on this path. Dynamic import keeps setup's static
    // graph unchanged (mode-recovery joins settings/dispatch/mode-profiles,
    // which setup already loads, but only after the decision point runs).
    const { planModeRecovery, recoverModeLayoutAtBoot } = await import('./layout/mode-recovery')
    if (!isCurrent()) {
      dlog(`setup():.then superseded after mode-recovery import gen=${generation}`)
      return
    }
    const entering = planModeRecovery(layout)
    if (entering) {
      dlog(`modeRecovery:enter`)
      await recoverModeLayoutAtBoot(entering)
      bootStep(`mode-recovery gen=${generation}`)
      dlog(`modeRecovery:done`)
    } else if (facetOpen || facetWidth) {
      dlog(`applyMainDrawer:call`)
      applyMainDrawer(layout)
      dlog(`applyMainDrawer:returned (async restore in flight)`)
    } else {
      dlog(`applyMainDrawer:skipped (no restore flags)`)
      // beginMainDrawerRestoreGuard already ran; do not leave drawer suppressed.
      unsuppressMainDrawer()
    }
    // OS mode on a mobile viewport forces single-drawer mode. Runs AFTER the
    // owned-model bootstrap + boot placement + drawer restore so the mode
    // switch projects a real model (the OS slots are written and the entering
    // single slot is restored). Idempotent; no-op when OS mode is off or the
    // viewport is desktop.
    try {
      const { syncOsMobileDrawerMode } = await import('./os/os-mode')
      await syncOsMobileDrawerMode()
    } catch (err) {
      dlog('syncOsMobileDrawerMode failed (non-fatal)', err)
    }
    dlog(`setup():.then end gen=${generation}`)
    cancelBootWatchdog()
    bootStep(`setup-done gen=${generation}`, `elapsed since start`)
  }).catch((err) => {
    dlog(`setup():.then caught error gen=${generation}`, err)
    cancelBootWatchdog()
    bootError(`setup gen=${generation}`, err)
    if (!isCurrent()) return
    dwarn('Canvas: split persistence load failed, mounting with defaults:', err)
    logPersistLoad('null-response', {
      reason: 'load-promise-reject',
      generation,
      layout: null,
    })
    // If the load succeeded but bootstrap failed, the repos may already
    // be armed. Disarm them so a broken setup doesn't keep writing
    // layout/settings to disk from a torn-down state.
    disarmLayoutRepo()
    disarmSettingsRepo()
    // If the restore guard was never lifted (or load failed before
    // beginMainDrawerRestoreGuard), ensure the drawer is visible.
    try { unsuppressMainDrawer() } catch { /* ignore */ }
  })

  // The split repositories own their temporary backend listeners. There is no
  // permanent listener here, so duplicate or late responses cannot hydrate a
  // newer setup generation.

  // Return teardown — called when extension is disabled
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    active = false
    cancelBootWatchdog()
    // A newer setup owns the shared cleanup registry and backend context.
    if (generation !== currentLifecycleGeneration()) return
    plog(`setup teardown gen=${generation}`)
    // LUMI-21: mark the lifecycle inactive BEFORE the cleanup chain — every
    // teardown-armed async continuation (hidden-sync debounce, lazy
    // import() thens) checks the lifecycle and no-ops once this is false.
    endLifecycle(generation)
    cleanupAll()
    // Catch-all: drop any Canvas sheet, root class or root variable a
    // feature teardown missed, so a disabled Canvas leaves the host clean.
    sweepCanvasDom()
    // Keep the load guard active while cleanup tears down observers. This
    // prevents stopMainDrawerPersistence from saving host defaults during
    // hydration; cancel the load before disarming persistence below.
    cancelLoadSavedLayout()
    // The cleanup chain above owns the intended final persistence flush.
    // Disarm only after it has run so later continuations cannot write through
    // either repo or the settings panel's retained backend context.
    disarmLayoutRepo()
    disarmSettingsRepo()
    setSettingsRepoBackendCtx(null)
    clearSettingsPanelContext()
    if (getBackendCtx() === ctx) setBackendCtx(null)
    // Clear the host-bridge context only AFTER the cleanup chain has fully
    // run (2026-09-12): feature teardowns use ctx.ui for built-in tab restore.
    // The generation check above guarantees we never clear a newer ctx.
    setHostBridgeContext(null)
  }
}
