import type { LayoutModel, TabKey, Side, DrawerSide, HostTabEntry, ObservedWorld } from '../../core/model'
import { builtinKey, extensionKey, parseBuiltinKey, parseExtensionKey, isBuiltinKey, isExtensionKey } from '../../core/model'
import type { HostPort, LiveTabId, PlaceResult, WriteResult, DrawerState } from '../port'
import { findStoreData, getMainDrawerSide, isMainDrawerOpen } from '../../store'
import { getMainSidebar } from '../../dom/lumiverse'
import { getMainDrawerWidth } from '../../dom/lumiverse'
import { getHostDrawerSettings, patchHostDrawerSettings, writeHostDrawerSettingsViaApi } from '../../dom/host-settings'
import { getTabAssignments } from '../../tabs/assignment'
import { getHostBridge } from '../../dom/host-bridge'
import { resolvePrimaryActiveTabId, getActiveSecondaryTabId } from '../../tabs/active-tab'
import {
  getCanvasHiddenTabIds,
  setCanvasHiddenTabIds,
} from '../../tabs/canvas-hidden'
import {
  ensureSecondaryShellMounted,
  getSecondaryWrapper,
  isSecondarySidebarOpen,
  openSecondarySidebar,
  closeSecondarySidebar,
} from '../../sidebar/secondary'
import {
  assignToSecondary,
  unassignFromSecondary,
} from '../../sidebar/secondary-drawer'
import {
  addSecondaryTabButton,
  removeSecondaryTabButton,
  reorderSecondaryTabButtons,
  secondaryTabButtonsReady,
  reorderHostMainTabButtons,
  hideMainTabButton,
  showMainTabButton,
  showSecondaryTab,
  applyHiddenTabIdsToSecondary,
  applyHiddenTabIdsToMirror,
  applyHiddenTabIdsToHostMain,
  findMainTabButton,
} from '../../tabs/buttons'
import { getModel } from '../../recon/dispatch'
import { isPhoneWidthActive } from '../../layout/desktop-widths'
import { navigateHostTab } from '../../tabs/host-navigation'
import { drawerObserver } from '../../sidebar/drawer-observer'
import { liveIdForKey, keyForLiveId, type TabShape } from '../../tabs/identity'
import { getMainMirrorDrawer, isMainMirrorActive } from '../../sidebar/main-mirror-drawer'
import { getSecondaryTabList } from '../../sidebar/secondary'
import { readVisibleTabIdsFromList } from '../../tabs/live-tab-order'
import {
  CANVAS_MAIN_ACTIVE_CLASS,
  CANVAS_MAIN_OPEN_CLASS,
  MAIN_MIRROR_WIDTH_VAR,
  SECONDARY_WIDTH_VAR,
} from '../../sidebar/styles'
import { isMainDrawerRestorePending } from '../../sidebar/main-persist'
import { dlog } from '../../debug/log'
import { currentLifecycleGeneration, isLifecycleCurrent } from '../../lifecycle/instance'
import {
  clearGhostPresentationPending,
  setGhostPresentationPending,
} from '../../tabs/ghost-presentation'

const DEFAULT_WIDTH = 420

// -----------------------------------------------------------------------
// Ghost facade keys (LUMI-29): a model TabKey absent from the live
// inventory re-feeds itself into applySyncFromHost forever through the
// synthesis loop in observe() — the model keeps a tab whose extension was
// turned off, and every Canvas surface renders a dead strip button
// (label-only mirror twin with no icon; click and right-click are no-ops
// because both forward to the missing host twin).
//
// The tracker gives a missing EXTENSION key a grace window: its Canvas strip
// buttons are suppressed immediately, while the model entry remains for
// GHOST_FACADE_GRACE_MS so a transient host re-render can restore it. Sustained
// absence stops synthesizing the entry — the authoritative host-sync then
// drops the key from the model (and prunes hidden/menuHidden with it). A
// re-registered tab clears both the clock and visual suppression. The first
// absence arms a one-shot retry that re-fires the world-change signal after
// the window — without it the sync that armed the clock would be the LAST
// round (nothing else changes, so nothing re-observes) and the ghost would
// persist.
//
// Extension keys only: DOM-placed built-ins legitimately have no live
// button while their registry root lives in a Canvas shell, and must keep
// the synthesis lifeline (observe() contract comment above).
// -----------------------------------------------------------------------
const GHOST_FACADE_GRACE_MS = 10_000
const _facadeMissingSince = new Map<TabKey, number>()
const _ghostRetryTimers = new Map<TabKey, ReturnType<typeof setTimeout>>()

function clearGhostRetry(key: TabKey): void {
  const timer = _ghostRetryTimers.get(key)
  if (timer !== undefined) {
    clearTimeout(timer)
    _ghostRetryTimers.delete(key)
  }
}

/** One-shot re-sync after the grace window (see tracker comment above). */
function armGhostRetry(key: TabKey): void {
  clearGhostRetry(key)
  const gen = currentLifecycleGeneration()
  const timer = setTimeout(() => {
    _ghostRetryTimers.delete(key)
    if (!isLifecycleCurrent(gen)) return
    emitWorldChanged()
  }, GHOST_FACADE_GRACE_MS + 250)
  _ghostRetryTimers.set(key, timer)
}

/** Forget a key's absence state (tab re-registered, left the model, or purged). */
function forgetMissingFacadeKey(key: TabKey, restorePresentation = true): void {
  _facadeMissingSince.delete(key)
  clearGhostRetry(key)
  if (restorePresentation) setGhostPresentationPending(key, false)
}

/**
 * World-change signal fan-out. `onWorldChanged` registers its notify
 * closure here so module-internal paths (the ghost-retry timer) can ask
 * the dispatcher for a fresh host-sync without a static dispatch import.
 */
const _worldNotifies = new Set<() => void>()
function emitWorldChanged(): void {
  for (const notify of Array.from(_worldNotifies)) notify()
}

// ---------------------------------------------------------------------------
// Helper: read secondary width from CSS custom property
// ---------------------------------------------------------------------------
/** ≤600px, the shared mobile breakpoint (local copy: importing
 *  sidebar/mobile-exclusion here would pull the shell graph into the host
 *  adapter's load chain). */
function isPhoneViewport(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(max-width: 600px)').matches
  } catch {
    return false
  }
}

function readSecondaryWidth(): number {
  if (typeof document === 'undefined') return DEFAULT_WIDTH
  return parseFloat(document.documentElement.style.getPropertyValue(SECONDARY_WIDTH_VAR)) || DEFAULT_WIDTH
}

// ---------------------------------------------------------------------------
// Helper: classify a drawer tab as 'builtin' or 'extension'
// ---------------------------------------------------------------------------
// The drawer's `extensionId` is parsed from the tabId format
// `spindle:{extId}:tab:{id}:{counter}` (parts[1]). For Lumiverse built-in
// tabs (Personas, Lorebook, Wallpaper, …) the data-tab-id is just the bare
// id with no spindle prefix, so the parser yields `parts[1] = undefined
// → 'unknown'`. The host's `getBuiltInTabRoot` is the source of truth:
// it returns a registry root iff the host knows the tab as built-in.
//
// Classification is stable: once the host bridge is available (after
// `setup()` registers the context), the same tabId always classifies
// the same way, so the model's TabKey doesn't shift across re-observes.
function classifyTab(tabId: string, drawerExtensionId: string): 'builtin' | 'extension' {
  const bridge = getHostBridge()
  if (bridge?.ui?.getBuiltInTabRoot) {
    try {
      if (bridge.ui.getBuiltInTabRoot(tabId)) return 'builtin'
    } catch {
      // Bridge threw (e.g. tab not registered, permission revoked) — fall
      // through to the drawer's signal. The placement pipeline will retry
      // classification at placement time and surface the real cause.
    }
  }
  return (!drawerExtensionId || drawerExtensionId === 'unknown') ? 'builtin' : 'extension'
}

// ---------------------------------------------------------------------------
// Helper: resolve a live drawer tab's TabKey
// ---------------------------------------------------------------------------
function tabKeyFromDrawerTab(t: { id: string; extensionId: string; title: string }): TabKey {
  if (classifyTab(t.id, t.extensionId) === 'builtin') return builtinKey(t.id)
  return extensionKey(t.extensionId || 'unknown', t.title)
}

/** Live inventory tab: the observer's ObservedTab with a guaranteed frozen key. */
type LiveDrawerTab = TabShape & { key: TabKey }

/** The observer is the host's live tab inventory and preserves DOM order. */
function liveDrawerTabs(): LiveDrawerTab[] {
  // Observer-only on purpose: the DrawerObserver registers untagged
  // extension buttons (class-based scan) so this inventory is COMPLETE and
  // STABLE. Unioning the fiber store here instead caused a reconcile/
  // persist cascade — findStoreData(true) inside observe() can land on any
  // extension's partial store (LumiBooks vs Hone vs the root store), so the
  // merged world flip-flopped between rounds and SAVE_LAYOUT never settled.
  return drawerObserver.getAllTabs()
    .map((tab) => ({
      id: tab.tabId,
      extensionId: tab.extensionId === 'unknown' ? '' : tab.extensionId,
      title: tab.title,
      root: tab.button,
      titles: tab.titles,
      // Frozen identity from the registry. The derivation fallback covers
      // legacy-injected ObservedTab shapes (test doubles) that predate the
      // sticky-key field.
      key: tab.key ?? tabKeyFromDrawerTab({ id: tab.tabId, extensionId: tab.extensionId, title: tab.title }),
    }))
}

// ---------------------------------------------------------------------------
// Helper: resolve a TabKey to a live tab id via the store
// ---------------------------------------------------------------------------
// The full resolution precedence lives in tabs/identity.ts (liveIdForKey) —
// the ONLY fallback logic in the codebase. This wrapper feeds it the live
// inventory.
function resolveTabKey(key: TabKey): LiveTabId | null {
  return liveIdForKey(key, liveDrawerTabs())
}

// ---------------------------------------------------------------------------
// Helper: resolve the side for a live tab against the assignment facade.
//
// The assignment facade (tabs/assignment.ts) is derived from the owned model
// and keyed by TabKey ('builtin:wallpaper', 'ext:foo:bar'), NOT by the liveId
// ('wallpaper'). Looking the facade up by liveId always misses, which forces
// every DOM-placed secondary tab back to 'primary' in the observed world —
// applySyncFromHost then reverts the move on the next host-sync and the
// second drawer never sticks (2026-07-31 rClick regression). Resolve the
// TabKey first, then read the facade.
// ---------------------------------------------------------------------------
export function entryLocationFor(
  tab: { id: string; extensionId: string; title: string; key?: TabKey },
  assignments: Map<string, Side>,
): Side {
  const direct = assignments.get(tab.key ?? tabKeyFromDrawerTab(tab))
  if (direct) return direct
  // Re-keyed tab (2026-08-16): the tagger re-keys the observer entry from the
  // title id to the tagged spindle id, so the observed key ('ext:hone/Hone')
  // differs from the model's pre-tag key ('builtin:Hone' or 'ext:old/Hone').
  // The facade lookup above misses and the tab would observe as 'primary',
  // making applySyncFromHost flip a user's secondary placement back to the
  // main drawer on the next sync. Fall back to a TITLE match on the facade —
  // the tab's title is stable across re-keys.
  for (const [facadeKey, side] of assignments) {
    const builtin = parseBuiltinKey(facadeKey)
    if (builtin && builtin === tab.title) return side
    const ext = parseExtensionKey(facadeKey)
    if (ext && ext.tabName === tab.title) return side
  }
  return 'primary'
}

// ---------------------------------------------------------------------------
// Helper: build the HostTabEntry for a given live tab
// ---------------------------------------------------------------------------
function buildHostEntry(tab: { id: string; extensionId: string; title: string; root?: unknown; key: TabKey }): HostTabEntry {
  const assignments = getTabAssignments()
  const location: Side = entryLocationFor(tab, assignments)
  const key = tab.key
  const canvasHidden = new Set(getCanvasHiddenTabIds())
  // S2: the host's hiddenTabIds filter only describes a REAL surface when
  // the host drawer itself is visible — i.e. when the Canvas main shell is
  // NOT active (mobile until S6). On desktop the shell is the surface,
  // hidden is model/canvas-copy truth, and a STALE host settings list must
  // not keep the reconcile's diffHidden fighting (write is gone).
  const hostHidden = !isMainMirrorActive()
    ? getHostDrawerSettings()?.hiddenTabIds
      ? new Set(getHostDrawerSettings()!.hiddenTabIds as string[])
      : new Set<string>()
    : new Set<string>()
  const isHidden = canvasHidden.has(tab.id) || hostHidden.has(tab.id)
  const primaryActive = resolvePrimaryActiveTabId()
  const secondaryActive = getActiveSecondaryTabId()

  return {
    key,
    liveId: tab.id,
    isBuiltin: !tab.extensionId,
    location,
    isHidden,
    isActiveInPrimary: primaryActive === tab.id,
    isActiveInSecondary: secondaryActive === tab.id,
    hasContentRoot: tab.root != null,
  }
}

/**
 * Build a synthetic HostTabEntry for a tab in the assignment map that is
 * NOT in the live drawer inventory. Used for secondary-assigned tabs whose
 * host button was hidden or DOM-placed. The argument is a model TabKey (the
 * key the owned model uses), not a liveId; the entry's `key` must match
 * the model so `applySyncFromHost` does not invent a duplicate.
 */
function buildEntryFromAssignment(tabKey: string): HostTabEntry {
  const assignments = getTabAssignments()
  const location: Side = assignments.get(tabKey) === 'secondary' ? 'secondary' : 'primary'
  // Assignment keys are TabKeys, while hidden and active state is tracked by
  // live ID. Builtins resolve even without a drawer button; a missing
  // extension key resolves to null during its ghost grace window.
  const liveId = resolveTabKey(tabKey as TabKey)
  const canvasHidden = new Set(getCanvasHiddenTabIds())
  const isHidden = liveId !== null && canvasHidden.has(liveId)
  const primaryActive = resolvePrimaryActiveTabId()
  const secondaryActive = getActiveSecondaryTabId()

  return {
    key: tabKey as TabKey,
    liveId: '',
    isBuiltin: false,
    location,
    isHidden,
    isActiveInPrimary: liveId !== null && primaryActive === liveId,
    isActiveInSecondary: liveId !== null && secondaryActive === liveId,
    hasContentRoot: false,
  }
}

/**
 * Does the Canvas main shell OWN the primary drawer surface right now?
 *
 * Same condition observe() uses to read SHELL truth for primary open/width:
 * canvas-main mode active (CANVAS_MAIN_ACTIVE_CLASS on <html>) AND the boot
 * restore guard has lifted (isMainDrawerRestorePending() == false).
 *
 * While TRUE, the shell is the ONLY writer of primary open — every shell
 * transition (open/close) persists itself via the setDrawer intent, and
 * observe() feeds shell truth back into the model. A model→chrome drawer
 * write landing in this window is definitionally a STALE echo of an
 * in-flight shell transition (the intent queue is async; the shell has
 * already moved on), and forcing it re-triggers the shell's own persist —
 * the open/close ping-pong → SAVE_LAYOUT freeze (2026-09 live-verify #1).
 */
export function mainShellOwnsPrimarySurface(): boolean {
  try {
    return (
      typeof document !== 'undefined'
      && document.documentElement.classList.contains(CANVAS_MAIN_ACTIVE_CLASS)
      && !isMainDrawerRestorePending()
    )
  } catch {
    return false
  }
}

// ===========================================================================
// LumiverseHost — HostPort implementation against live Lumiverse
// ===========================================================================
export class LumiverseHost implements HostPort {
  // Latest dispose function returned by onWorldChanged. Stored so
  // setup.ts can call shutdown() to disconnect all observers (body,
  // sidebar, mirror, and the DrawerObserver registrations) without
  // having to track the unsub function separately. The dispatch
  // layer's shutdown() invokes _unsubscribeWorldChanged first, which
  // is the same dispose function; storing it here lets the host
  // expose its own shutdown() for callers that don't go through
  // dispatch.shutdown().
  private _dispose: (() => void) | null = null

  /**
   * Disconnect all observers owned by this host. Safe to call multiple
   * times. After shutdown(), observe() will still work but no
   * callbacks will fire.
   */
  shutdown(): void {
    this._dispose?.()
    this._dispose = null
    // Ghost tracker (LUMI-29): cancel pending grace retries and forget
    // absence state — a re-enabled session must re-derive it, never inherit
    // the disabled session's timers (LUMI-21 continuation class).
    for (const key of Array.from(_ghostRetryTimers.keys())) clearGhostRetry(key)
    _facadeMissingSince.clear()
    clearGhostPresentationPending()
  }

  // -----------------------------------------------------------------------
  // observe — one fresh snapshot, bypassing TTL caches
  //
  // CONTRACT: this snapshot is authoritative for applySyncFromHost, which
  // rebuilds the model wholesale — a tab missing here is dropped from the
  // model. Secondary-assigned tabs whose host button is hidden or
  // DOM-placed MUST therefore still appear, via the facade-derived
  // buildHostEntry/buildEntryFromAssignment below (facade reads are keyed
  // by TabKey — see entryLocationFor). Without these entries a host-sync
  // taken before restored tabs are placed would wipe them from the model.
  // -----------------------------------------------------------------------
  observe(): ObservedWorld {
    findStoreData(true)

    const liveTabs = liveDrawerTabs()
    // Dedup by TabKey, not by liveId. The assignment facade is keyed by
    // TabKey (e.g. "ext:foo:bar"); live tabs carry a separate liveId
    // (e.g. "spindle:foo:tab:bar:0"). Deduping by liveId would double-count
    // every assignment entry and grow the model unboundedly each host-sync
    // round, triggering an infinite setOrder cascade.
    const seen = new Set<string>()
    const entries: HostTabEntry[] = []

    // Tabs from the live host inventory (frozen keys from the registry —
    // never re-derived from tagging state). A key back in the inventory is
    // alive — clear any ghost clock or presentation suppression (LUMI-29).
    for (const t of liveTabs) {
      const key = t.key
      seen.add(key)
      forgetMissingFacadeKey(key)
      entries.push(buildHostEntry(t))
    }

    // Tabs from the assignment map that aren't in the drawer store
    // (e.g. secondary-assigned tabs whose host button was hidden or DOM-placed).
    // The key here is a model TabKey, so the seen check must compare against
    // the live-tab TabKey space, not the liveId.
    //
    // TITLE-BASED DEDUP (REFACTOR-PLAN v2 §4.3): a facade key whose TITLE
    // matches a live entry is the SAME tab under a legacy pre-canonicalization
    // key (e.g. the model holds 'builtin:Hone' from before sticky keys while
    // the live world carries the frozen 'ext:unknown/Hone'). Key-only dedup
    // would emit both and applySyncFromHost would grow a permanent duplicate
    // (the facade re-derives from the model, so the ghost self-sustains).
    // Skipping same-title facade entries makes legacy→canonical key
    // migration atomic within one sync round. Safe against false positives:
    // builtin keys parse to bare ids ('loom'), never to display titles
    // ('Loom'), and disambiguated extension keys carry the '@N' suffix.
    const liveByTitle = new Map<string, TabKey>()
    for (const t of liveTabs) {
      if (!liveByTitle.has(t.title)) liveByTitle.set(t.title, t.key)
    }
    const assignments = getTabAssignments()
    for (const [tabKey] of assignments) {
      if (seen.has(tabKey)) continue
      const title = parseBuiltinKey(tabKey) ?? parseExtensionKey(tabKey)?.tabName
      if (title && liveByTitle.has(title)) continue
      // Ghost grace (LUMI-29): an extension key the live inventory has been
      // missing past the grace window is dead — its extension was turned
      // off. Skip the synthesis so the authoritative sync drops the key
      // from the model instead of sustaining it forever.
      if (isExtensionKey(tabKey)) {
        const nowMs = Date.now()
        let missingSince = _facadeMissingSince.get(tabKey)
        if (missingSince === undefined) {
          missingSince = nowMs
          _facadeMissingSince.set(tabKey, missingSince)
          armGhostRetry(tabKey)
          setGhostPresentationPending(tabKey, true)
        }
        if (nowMs - missingSince >= GHOST_FACADE_GRACE_MS && !getModel()?.organization) {
          dlog('[host] observe: extension key absent past ghost grace — dropping from observed world', {
            key: tabKey,
            missingForMs: nowMs - missingSince,
          })
          // Keep the presentation suppressed while the authoritative sync
          // commits the drop. Restoring it here would briefly flash the dead
          // row between grace expiry and the model commit.
          forgetMissingFacadeKey(tabKey, false)
          continue
        }
      }
      entries.push(buildEntryFromAssignment(tabKey))
      seen.add(tabKey)
    }

    // Keys that left the facade (model) no longer need absence state.
    for (const key of Array.from(_facadeMissingSince.keys())) {
      if (!assignments.has(key)) forgetMissingFacadeKey(key)
    }

    // Secondary order is Canvas-owned: derive it from the actual secondary
    // tab-list DOM order (data-tab-id sequence) rather than the primary
    // drawer's button sequence. The primary sequence preserves the tabs'
    // ORIGINAL positions, so once a user moves tabs out of primary order the
    // observed secondary order can never match the model — every reconcile
    // then issues a redundant setOrder write (and a phantom order that could
    // fight drag-reorders). Entries without a live secondary button keep
    // their observed position at the end.
    const secondaryIds = readVisibleTabIdsFromList(getSecondaryTabList())
    if (secondaryIds.length > 0) {
      const primaryEntries = entries.filter(e => e.location !== 'secondary')
      const secondaryEntries = entries.filter(e => e.location === 'secondary')
      const byLiveId = new Map(secondaryEntries.map(e => [e.liveId, e]))
      const ordered: HostTabEntry[] = []
      const placed = new Set<string>()
      for (const id of secondaryIds) {
        const entry = byLiveId.get(id)
        if (entry && !placed.has(id)) {
          ordered.push(entry)
          placed.add(id)
        }
      }
      for (const e of secondaryEntries) {
        if (!placed.has(e.liveId)) ordered.push(e)
      }
      entries.length = 0
      entries.push(...primaryEntries, ...ordered)
    }

    const drawerSide: DrawerSide = getMainDrawerSide() === 'left' ? 'left' : 'right'
    // S5 rewire: while the Canvas main shell owns the primary surface
    // (canvas-main mode active AND the boot restore guard has lifted),
    // primary open/width are SHELL truth — CANVAS_MAIN_OPEN_CLASS +
    // MAIN_MIRROR_WIDTH_VAR — not the host wrapper. The host is store-open
    // forever and headless in this mode, so reading it forced
    // model.primary.open=true forever (closing the shell never persisted).
    // During the restore window the shell still shows its pre-restore
    // (closed) state: keep host reads there so boot persists stay
    // byte-identical to pre-S5 behavior (no transient open:false clobber of
    // the stored open:true). Mirrors snapshot.ts's readPrimaryOpen/Width.
    let shellOwnsPrimary = false
    let shellPrimaryOpen = false
    let shellPrimaryWidth = 0
    if (mainShellOwnsPrimarySurface()) {
      shellOwnsPrimary = true
      try {
        shellPrimaryOpen = document.documentElement.classList.contains(CANVAS_MAIN_OPEN_CLASS)
        const w = parseFloat(
          document.documentElement.style.getPropertyValue(MAIN_MIRROR_WIDTH_VAR),
        )
        shellPrimaryWidth = isFinite(w) && w > 0 ? w : 0
      } catch {
        /* non-DOM test environment */
      }
    }
    const primaryOpen = shellOwnsPrimary ? shellPrimaryOpen : isMainDrawerOpen()
    let primaryWidth = shellOwnsPrimary
      ? (shellPrimaryWidth || getMainDrawerWidth() || DEFAULT_WIDTH)
      : (getMainDrawerWidth() || DEFAULT_WIDTH)
    const secondaryOpen = isSecondarySidebarOpen()
    let secondaryWidth = readSecondaryWidth()
    // Phone-sized screens draw both drawers full-bleed, so the live widths
    // are the screen width, not a choice the member made. Report the model's
    // own (desktop) widths instead, or the next save overwrote them with
    // e.g. 390px and desktop came back with phone-width drawers (Round 2 M5).
    const owned = getModel()
    if (owned) {
      const phone = isPhoneViewport()
      if (phone || isPhoneWidthActive('primary')) primaryWidth = owned.drawers.primary.width
      if (phone || isPhoneWidthActive('secondary')) secondaryWidth = owned.drawers.secondary.width
    }

    return {
      // Organization order is model-owned; the native DOM includes nested,
      // noninteractive mount anchors whose order Canvas must not mutate.
      tabs: getModel()?.organization ? entries.sort((a, b) => {
        const model = getModel()!
        const order = [...model.primary, ...model.secondary]
        const rank = (entry: HostTabEntry) => { const index = order.indexOf(entry.key); return index < 0 ? order.length : index }
        return rank(a) - rank(b)
      }) : entries,
      inventory: drawerObserver.getSnapshot(),
      drawerSide,
      primaryOpen,
      primaryWidth,
      secondaryOpen,
      secondaryWidth,
    }
  }

  // -----------------------------------------------------------------------
  // resolve — map a stable TabKey to a session-specific LiveTabId
  // -----------------------------------------------------------------------
  resolve(key: TabKey): LiveTabId | null {
    return resolveTabKey(key)
  }

  // -----------------------------------------------------------------------
  // findKey — map a LiveTabId back to its stable TabKey
  // -----------------------------------------------------------------------
  findKey(id: LiveTabId): TabKey | null {
    const tabs = liveDrawerTabs()

    // Key-shaped input (legacy layouts may carry TabKeys in live-id slots —
    // the round-2 "TabKey poison"): resolve through the key→live direction
    // first so a stored key round-trips to its canonical frozen key. The
    // old assignment-map fallback here invented garbage 'ext:…' keys.
    if (isBuiltinKey(id) || isExtensionKey(id)) {
      const live = liveIdForKey(id as TabKey, tabs)
      if (live !== null) {
        const key = keyForLiveId(live, tabs)
        if (key !== null) return key
      }
      return null
    }

    return keyForLiveId(id, tabs)
  }

  // -----------------------------------------------------------------------
  // placeTab — move a tab between drawers
  // -----------------------------------------------------------------------
  async placeTab(id: LiveTabId, to: Side): Promise<PlaceResult> {
    try {
      const assignments = getTabAssignments()
      // Facade is TabKey-keyed; resolve the liveId first (see entryLocationFor).
      const key = this.findKey(id) ?? id
      const current = assignments.get(key) ?? 'primary'
      if (current === to) return { placed: true }

      ensureSecondaryShellMounted({ initialOpen: false })

      if (to === 'secondary') {
        await assignToSecondary(id)
        return { placed: true }
      } else {
        await unassignFromSecondary(id)
        return { placed: true }
      }
    } catch (e) {
      return { placed: false, reason: String(e) }
    }
  }

  // -----------------------------------------------------------------------
  // setOrder — write the full tab order for one side
  // -----------------------------------------------------------------------
  async setOrder(side: Side, ids: LiveTabId[]): Promise<WriteResult> {
    try {
      dlog('[host] setOrder:start', { side, ids })
      if (getModel()?.organization) return 'ok'
      if (side === 'secondary') {
        if (!secondaryTabButtonsReady(ids)) {
          dlog('[host] setOrder:secondary-not-ready', { ids })
          return 'degraded'
        }
        reorderSecondaryTabButtons(ids)
        // Secondary order is Canvas-owned. The host's tabOrder is the primary
        // drawer order; writing secondary ids here would overwrite it.
        return 'ok'
      }

      // S2: the drawerSettings.tabOrder patch is GONE (Q2 — no host
      // settings writes for order/hidden). What converges the OBSERVED
      // world instead is the live host DOM: applySyncFromHost rebuilds
      // primary order wholesale from the host button sequence
      // (drawer-observer sorts by compareDocumentPosition), so keep ONLY
      // the invisible DOM reorder of the (CSS-hidden) host buttons. The
      // mirror strip needs no reorder — the flat renderer renders model
      // order on each commit (reorderMainMirrorTabButtons died with the
      // parity layer).
      reorderHostMainTabButtons(ids)
      dlog('[host] setOrder:dom-reordered', { side, ids })
      return 'ok'
    } catch {
      return 'failed'
    }
  }

  // -----------------------------------------------------------------------
  // setHidden — apply the full hidden set for one side
  // -----------------------------------------------------------------------
  async setHidden(_side: Side, ids: LiveTabId[]): Promise<WriteResult> {
    try {
      // LUMI-21: the lazy dispatch import below awaits; if the extension is
      // disabled (or superseded by a newer setup) while it resolves, the
      // continuation must not write the Canvas hidden copy or re-apply the
      // strips against the torn-down/restored vanilla UI. Boot shares the
      // boot generation, so boot-restore merges are unaffected.
      const armedGeneration = currentLifecycleGeneration()
      // S2: the host drawerSettings.hiddenTabIds patch is GONE (Q2/Q3 —
      // the model owns `hidden`; the Canvas copy is a hydrate bridge and
      // converge target). Converge the Canvas copy to this side's model
      // projection (keep the OTHER side's stored hides), then DOM-apply
      // directly — idempotent on every reconcile-driven hide change (boot
      // restore, DnD, Configure).
      const assignments = getTabAssignments()
      const sideIds = new Set<string>()
      for (const tab of liveDrawerTabs()) {
        const assignedSide = assignments.get(tab.key)
        if ((assignedSide === 'secondary') === (_side === 'secondary')) {
          sideIds.add(tab.id)
        }
      }
      // Facade keys (TabKey) for tabs with no live inventory entry (e.g.
      // DOM-placed secondary tabs whose host button was removed).
      for (const [key, assignedSide] of assignments) {
        if ((assignedSide === 'secondary') === (_side === 'secondary')) sideIds.add(key)
      }
      const canvasOtherSide = getCanvasHiddenTabIds().filter(id => !sideIds.has(id))

      // OS mode (D3): a CLOSED window keeps its strip button suppressed even
      // after a Start-menu manage un-hide — menu-hidden (model.hidden) and
      // strip-presence are independent; reopening is the launch path's job
      // (openWindowInDrawerByLiveId clears closed + hidden together). Merge
      // the closed set — resolved to live ids — into the STRIP applies only:
      // the Canvas copy stays pure model.hidden (closed∧unhidden ids must
      // never leak into hiddenTabIds persist / Configure draft state), and
      // closed∧hidden ids stay in the copy via `ids` as before.
      const closedOnlyLiveIds = new Set<string>()
      try {
        const { getModel } = await import('../../recon/dispatch')
        const model = getModel()
        if (model && model.closed.length > 0) {
          const hiddenKeys = new Set<string>(model.hidden)
          for (const key of model.closed) {
            if (hiddenKeys.has(key)) continue // carried by `ids` already
            const liveId = resolveTabKey(key)
            if (liveId) closedOnlyLiveIds.add(liveId)
          }
        }
      } catch {
        /* dispatch unavailable (stub env) — closed-set merge is best-effort */
      }
      if (!isLifecycleCurrent(armedGeneration)) {
        dlog('[host] setHidden: dropped post-teardown continuation')
        return 'degraded'
      }

      setCanvasHiddenTabIds([
        ...canvasOtherSide,
        ...ids.filter(id => !closedOnlyLiveIds.has(id)),
      ])
      const effective = new Set<string>([
        ...canvasOtherSide,
        ...ids,
        ...closedOnlyLiveIds,
      ])

      // Canvas-owned strip applies. The mirror strip's hidden state is
      // renderer-owned (model.hidden) — applyHiddenTabIdsToMirror skips
      // renderer-owned buttons; keep it for chrome-only parity during
      // boot windows before the first render.
      applyHiddenTabIdsToMirror(effective)
      applyHiddenTabIdsToSecondary(effective)
      applyHiddenTabIdsToHostMain(effective)
      return 'ok'
    } catch {
      return 'failed'
    }
  }

  // -----------------------------------------------------------------------
  // activate — make a tab the active one on a side
  // -----------------------------------------------------------------------
  async activate(side: Side, id: LiveTabId): Promise<WriteResult> {
    try {
      if (side === 'secondary') {
        // silent: this is a model→chrome echo (diffActive returns the model's
        // own active). Without silence, the tracked-active write re-dispatches
        // syncActive into the queue that just drove this reconcile — the
        // tracked-active ↔ reconcile feedback loop (swap-freeze, 2026-08-27).
        showSecondaryTab(id, { silent: true })
        return 'ok'
      }

      const tabs = liveDrawerTabs()
      const tab = tabs.find(t => t.id === id)
      if (!tab) return 'degraded'

      // Scope the host-button lookup to the MAIN sidebar. A global
      // document.querySelector('button[data-tab-id]') can match a Canvas
      // secondary button (which also carries data-tab-id) when the host's
      // main button is hidden or untagged — for extension tabs the host
      // button has no data-tab-id until the tagger runs, so the global query
      // would find the secondary button and activate the tab in the WRONG
      // drawer ("activates on the drawer it was moved from"). findMainTabButton
      // is sidebar-scoped and falls back to a title match for untagged
      // extension buttons.
      const hostBtn = findMainTabButton(id) as HTMLElement | null
      if (!hostBtn) {
        dlog('[host] activate: findMainTabButton returned null', { side, id })
        return 'degraded'
      }

      // S2: the mirror key/activateMainMirrorFromRestore machinery is
      // gone — a primary activation echo is just the host content click.
      // "Already active" is an idempotent no-op re-render. The mirror's
      // highlight/title follow the model (flat renderer).
      try {
        if (!navigateHostTab(id)) return 'degraded'
      } catch {
        /* host may throw during teardown */
      }
      return 'ok'
    } catch {
      return 'failed'
    }
  }

  // -----------------------------------------------------------------------
  // setDrawer — open/close/width on one drawer
  // -----------------------------------------------------------------------
  async setDrawer(side: Side, s: DrawerState): Promise<WriteResult> {
    try {
      if (side === 'secondary') {
        if (s.open) {
          openSecondarySidebar()
        } else {
          closeSecondarySidebar()
        }
        if (s.width > 0 && typeof document !== 'undefined') {
          document.documentElement.style.setProperty(SECONDARY_WIDTH_VAR, `${s.width}px`)
        }
        return 'ok'
      }

      // Shell-owned echo suppression (2026-09, live-verify #1): while the
      // Canvas shell owns the primary surface it is the ONLY writer of
      // primary open — every shell transition already persists itself via
      // its own setDrawer intent. A model→chrome write arriving here is a
      // STALE echo of an in-flight transition (async intent queue): forcing
      // it toggles the shell back, the toggle re-persists the opposite
      // state, and the two writers ping-pong SAVE_LAYOUT forever (freeze).
      // Suppress: shell truth converges into the model via observe() on the
      // next host-sync instead. Width: the model's width is itself a read
      // of MAIN_MIRROR_WIDTH_VAR — re-stamping the var from it is idempotent
      // at best, stale-fighting at worst; skip it too.
      //
      // Un-gated paths keep the toggle: mirror inactive (toggle is a no-op
      // without a shell) and the restore window (boot seeding owns the
      // pre-guard shell state — byte-identical to pre-fix behavior).
      if (mainShellOwnsPrimarySurface()) {
        dlog('[host] setDrawer: shell owns primary — stale echo suppressed', {
          open: s.open,
          width: s.width,
        })
        return 'ok'
      }

      const current = getHostDrawerSettings()

      if (current) {
        const patch: Record<string, unknown> = {}
        if (s.width > 0) {
          patch.width = s.width
        }
        patchHostDrawerSettings({ ...current, ...patch })
      }

      const { applyMainMirrorDrawer, openCanvasMainDrawer, closeCanvasMainDrawer } = await import(
        '../../sidebar/main-mirror-drawer'
      )

      if (s.open) {
        openCanvasMainDrawer()
      } else {
        closeCanvasMainDrawer()
      }
      if (s.width > 0) {
        if (typeof document !== 'undefined') {
          // Use the var the main shell actually reads (styles.ts). The old
          // '--canvas-main-mirror-width' literal matched no reader.
          document.documentElement.style.setProperty(MAIN_MIRROR_WIDTH_VAR, `${s.width}px`)
        }
      }

      return 'ok'
    } catch {
      return 'failed'
    }
  }

  // -----------------------------------------------------------------------
  // setSide — swap drawer locations (left ↔ right)
  // -----------------------------------------------------------------------
  async setSide(side: DrawerSide): Promise<WriteResult> {
    try {
      // S4: the flip is pure geometry on the Canvas shells (drawer-sync's
      // applyCanvasSideChange restyles both shells in place). The ONE host
      // side write per swap (patchHostDrawerSettings → hosted-API fallback,
      // 800ms echo guard) lives inside it — no local write here, so the
      // 500ms host watcher and the 800ms guard cannot fight a double write
      // (design doc §4 item 5).
      const ds = await import('../../sidebar/drawer-sync')
      const res = await ds.applyCanvasSideChange(side)
      // 'ok' = the host write landed (patch or API); 'degraded' = it did
      // not — reconcile's modelSideCorrection then converges the model on
      // the real side (2026-08-17 enable-toggle poison fix preserved). The
      // shells themselves never depend on the write (Canvas-owned geometry).
      dlog('[host] setSide', { side, result: res.writeOk ? 'ok' : 'degraded' })
      return res.writeOk ? 'ok' : 'degraded'
    } catch {
      return 'failed'
    }
  }

  // -----------------------------------------------------------------------
  // onWorldChanged — register a debounced world-change callback
  // -----------------------------------------------------------------------
  onWorldChanged(cb: () => void): () => void {
    let disposed = false
    let scheduled = false
    const notify = () => {
      if (disposed || scheduled) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
        if (!disposed) cb()
      })
    }
    // Ghost-retry fan-out (LUMI-29): the grace timer re-fires the world
    // change through this set so the dispatcher re-syncs after the window.
    _worldNotifies.add(notify)

    // DrawerObserver can report several registrations during one React commit.
    // Route those events through the same microtask gate as DOM readiness
    // observers so bootstrap/reconciliation sees one coherent world snapshot.
    const unreg1 = drawerObserver.onTabRegistered(notify)
    const unreg2 = drawerObserver.onTabUnregistered(notify)

    // React can commit the drawer after the initial fiber walk and without
    // emitting a DrawerObserver registration event. Watch the stable host
    // sidebar as a readiness signal so bootstrap cannot get stuck on []/
    // forever. The callback is microtask-coalesced because one React commit
    // commonly inserts several buttons and panel nodes.
    let sidebarObserver: MutationObserver | null = null
    const sidebar = getMainSidebar()
    if (sidebar) {
      sidebarObserver = new MutationObserver(notify)
      sidebarObserver.observe(sidebar, { childList: true, subtree: true })
    }

    let bodyObserver: MutationObserver | null = null
    if (!sidebar && typeof document !== 'undefined' && document.body) {
      bodyObserver = new MutationObserver(() => {
        const readySidebar = getMainSidebar()
        if (!readySidebar || sidebarObserver || disposed) return
        drawerObserver.start()
        sidebarObserver = new MutationObserver(notify)
        sidebarObserver.observe(readySidebar, { childList: true, subtree: true })
        bodyObserver?.disconnect()
        bodyObserver = null
        notify()
      })
      bodyObserver.observe(document.body, { childList: true, subtree: true })
    }

    let mirrorObserver: MutationObserver | null = null
    const mirror = getMainMirrorDrawer()
    if (mirror) {
      mirrorObserver = new MutationObserver(notify)
      mirrorObserver.observe(mirror, {
        attributes: true,
        attributeFilter: ['class'],
        subtree: true,
      })
    }

    // Fire immediately if tabs are already present (we missed the initial scan)
    const tabs = liveDrawerTabs()
    if (tabs.length > 0) {
      notify()
    }

    const dispose = () => {
      disposed = true
      _worldNotifies.delete(notify)
      unreg1()
      unreg2()
      sidebarObserver?.disconnect()
      bodyObserver?.disconnect()
      mirrorObserver?.disconnect()
    }
    this._dispose = dispose
    return dispose
  }
}
