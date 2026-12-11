# Tab Management

## Overview

Canvas manages tabs across two drawers: the main (Lumiverse-owned) and the secondary (Canvas-owned). The tab system handles button visibility, assignment tracking, active-tab state, context menus, and activation handoff when tabs move between drawers.

## Tab ID Format

Lumiverse assigns tab IDs in the format: `spindle:{extensionId}:tab:{tabName}:{counter}`

The `counter` is a session-variant suffix (`:1`, `:2`, `:3`) that changes across sessions. Canvas handles this via suffix-drift fallback: strip the trailing `:N` and match by the prefix.

## Assignment System (`tabs/assignment.ts`)

Since Task 10.6, `assignment.ts` is a **thin facade over the owned model** (`LayoutModel` in `core/model.ts`), not a private map:

- `getTabAssignments()` returns a fresh `Map` **derived from the model, keyed by TabKey** (`builtin:regex`, `ext:foo/Bar`) — **not** by liveId (`regex`, `spindle:foo:tab:bar:0`).
- Writes (`setTabAssignment`, `deleteTabAssignment`, mutating the returned Map) are **no-ops whenever the model is active** — placement state changes go through `dispatch({ t: 'move' | 'activate' | ... })`. The legacy in-memory map exists only pre-bootstrap and in tests.
- Reading the facade by liveId **always misses** — this caused three separate regressions (observed world reverting moves, restore placement failing, `placeTab` early-returns always wrong). See [pitfalls.md](pitfalls.md) §1 for the conversion rules (`host.findKey` / `liveIdForFacadeKey`).

### Key Functions

- `getTabAssignments()` — read the facade (model-derived, TabKey-keyed)
- `hasTabAssignment(tabId)` — check if assigned
- `setTabAssignment(tabId, panel)` — legacy write; no-op with an active model
- `deleteTabAssignment(tabId)` — legacy write; no-op with an active model
- `clearTabAssignments()` — reset all (called on teardown)
- `getTabSidebar(tabId)` — returns 'primary' or 'secondary'

### Moving tabs today: `placementFirstMoveByLiveId` (`recon/dispatch.ts`)

Right-click "Move to second drawer" no longer dispatches a model intent first. The flow is **placement-first**:

1. Capture the taskbar chrome decision **before** placement (moved tab's button still visible): if the moved tab is the mirror's active, capture the nearest visible neighbor (`findNeighborHostButtonFor`); else capture the active id for content re-assert.
2. `assignToSecondary(liveId)` — DOM placement now (button + root reparent + hide main button).
3. Chrome: explicit drawer open; neighbor handoff (`adoptMainMirrorNeighbor`) or active-content re-assert (host panel drift — see [pitfalls.md](pitfalls.md) §6).
4. Model: `dispatch({ t: 'move', ... })` **only when the model doesn't already have the tab in the target** ("model already in target" is the common case for restored tabs — the chrome steps above must not be skipped by an early return, see [pitfalls.md](pitfalls.md) §5).
5. Neighbor convergence: `dispatch({ t: 'activate', ... })` for the handoff target so the model's active doesn't lag the mirror key.

Built-in placement: `requestTabLocation` to the container is an allowlist silent no-op for most built-ins in this runtime, and `store.moveTabTo` is missing — the `via=dom` fallback (registry root reparent) is the real path; `via=bridge` works for allowlisted tabs.

### Context menus (two surfaces)

- **Main drawer** — Lumiverse's own ContextMenu (a direct host-tab right-click, or
  the mirror button's forwarded synthetic event, `main-renderer.onMirrorContextMenu`).
  Canvas injects into it (`context-menu/index.ts`): "Move to second drawer"/"Move to
  main drawer" (the move item is gated on the second drawer being enabled) plus
  **Minimize + Close** while OS mode is on (spec D14). Minimize is injected only when
  the tab is that drawer's open/active window (the model active is the predicate — a
  minimized window's item would be a no-op); Close is always injected. The OS pair is
  injected only when the menu carries tab-menu wording (labels toggle / "Configure
  tabs") so a foreign body portal never gets a destructive Close; each injected click
  dismisses the host menu with an `Escape` keydown.
- **Second drawer** — Canvas-owned `.canvas-tab-context-menu`
  (`tabs/tab-context-menu.ts`): labels toggle, Configure tabs, Move to …, and the
  same OS Minimize (open/active windows only) / Close pair.

## Button Management (`tabs/buttons.ts`)

### Main Sidebar

- `hideMainTabButton(tabId)` — sets `display: none` on the button
- `showMainTabButton(tabId)` — clears `display: none`
- `findMainTabButton(tabId)` — lookup by:
  1. `data-tab-id` attribute (fast path, set by tag-buttons)
  2. Direct `title` attribute match (LumiScript fallback)
  3. Store-based title match (pre-tag window)

### Secondary Sidebar

- `addSecondaryTabButton(tab)` — creates a button in `.sidebar-ux-tab-list` with icon, label, click handler (opens drawer + shows tab), and right-click handler (shows context menu). While OS mode is on the click handler is the D4 window-state toggle (`os/actions.toggleWindowByLiveId`) on every viewport — displayed window → minimize, minimized/closed → open/restore. Non-OS, tapping the active tab toggle-closes the drawer; on mobile that path requires effective taskbar mode (plain mobile is a no-op — see `docs/mobile.md`). The button is stamped with `data-canvas-facade-key` (the model TabKey it was created for) so the ghost sweeper can find it after its liveId stops resolving
- `removeSecondaryTabButton(tabId)` — removes the button
- `showSecondaryTab(tabId)` — activates a tab by setting `data-canvas-active` on the matching root, updating header title, toggling `sidebar-ux-tab-active` class on buttons
- `updateDrawerTabVisibility()` — shows/hides the drawer tab button based on whether any tabs are assigned

### Tab removal: extension teardown & ghost tabs (LUMI-29)

When an extension that owns a tab is turned off, the host removes its button and content root, but the OWNED MODEL would keep the key forever: `observe()`'s synthesis loop re-derives an entry from the assignment facade (which derives from the model), so the dead key re-feeds `applySyncFromHost` and every surface keeps rendering it — a ghost strip button (label-only mirror twin, no icon; click/contextmenu forward to the missing host twin and do nothing).

Two mechanisms clean this up:

1. **Ghost grace in `LumiverseHost.observe()`** — a missing EXTENSION key gets a 10 s grace window (`_facadeMissingSince`); absence that outlives it stops being synthesized, so the next authoritative host-sync drops the key from the model (and prunes `hidden`/`menuHidden` with it). The first absence arms a one-shot retry (`emitWorldChanged` fan-out in `onWorldChanged`) that re-syncs after the window — without it the arming sync would be the last round and the ghost would persist. Built-ins are never purged (DOM-placed built-ins legitimately have no live button). `shutdown()` clears the timers/tracker (LUMI-21 continuation class).
2. **Ghost-tab sweeper (`tabs/ghost-tabs.ts`)** — subscribes to model commits and removes the Canvas-OWNED secondary strip button when its facade key (`data-canvas-facade-key`) leaves the model entirely (a secondary→primary move keeps the key in `model.primary` and is not swept). Also removes orphaned `[data-canvas-moved]` roots, clears the tracked active when it pointed at the dead tab, and auto-closes the drawer when no secondary tabs remain. Wired in `setup.ts` via `registerCleanup`.

The grace is for model recovery, not a visible delay. On the first observed absence, Canvas immediately hides the key from its main-mirror strip and hides any Canvas-owned secondary strip button. If the extension re-registers during the 10 s window, the presentation returns with the existing model placement; sustained absence follows the normal authoritative drop and persistence path. This suppression does not mark the tab hidden in user settings.

### Settings Button Detection

`isSettingsButton(btn)` — heuristic to exclude the Settings tab from move operations. Checks class, aria-label, and title for "settings"/"preferences".

## Active Tab Tracking (`tabs/active-tab.ts`)

### Main Drawer

`getActiveTabId()` returns a discriminated union:
- `{ state: 'closed' }` — drawer is closed
- `{ state: 'active', id: string }` — the active tab's ID
- `{ state: 'other', id: string }` — some other tab is active
- `{ state: 'unknown' }` — can't determine

`resolvePrimaryActiveTabId()` — single user-visible primary active id (mirror exclusive key when pin on; else host DOM, then store).

`isTabActiveInMainDrawer(tabId)` — boolean over `resolvePrimaryActiveTabId` (shared by rClick, DnD, Configure).

### Secondary Drawer

`getActiveSecondaryTabId()` / `setActiveSecondaryTabId(tabId)` — in-memory tracking.

## Activation Handoff

The legacy `tabs/activation-handoff.ts` orchestration was **deleted** (Task 10.5; the file is now a stub kept only for `assignment.ts` compile parity). Neighbor handling lives in two layers:

### Model layer (`core/reduce.ts` — `applyMove`)

When the moved key was the source side's active, `applyMove` adopts `activeAfterRemoval(model, from, key)` — the nearest **visible** neighbor: the tab immediately above the moved slot, else the first selectable below (skipping hidden), else `null`. This is the durable truth of "Part A + Part B".

### Chrome layer (main shell, `main-renderer.ts` + `recon/dispatch.ts`)

For a primary → secondary move, the owned model selects the source replacement when the moved tab was active. After placement, `applyMainMirrorMoveChrome` reasserts the current `model.active.primary` in Lumiverse and settles the main shell's content:

- Resolve the host button with `findMainTabButton`, then use `navigateHostTab` rather than assuming `.click()` works. Foldered/organized tabs can have an `aria-hidden` anchor with no click handler; those go through `openDrawer`. A visible click that leaves host `drawerTab` unchanged is not success (live-verified 2026-11-01: Council's click returned while `drawerTab` stayed `profile`, so the parked panel stayed empty). `navigateHostTab` then calls `setDrawerTab` and does not force the drawer open.
- Call `onMainMirrorTabActivated(title, { open: false })` after host navigation. This re-parks host `panelContent` synchronously, on the next frame, and at 100/500/1500 ms if Lumiverse replaces the node during the move, without navigating again or changing the drawer's saved open state. A newer model primary aborts the follow-up.
- The model remains the selection authority; do not adopt Lumiverse's potentially stale `tabBtnActive` after placement. A newer model primary selection supersedes the pending handoff.
- Live DnD captures active selections before its mid-drag DOM changes, then uses this same post-commit handoff. Context-menu and non-organization Configure moves share the helper. While tab folders are on, strip drag is disabled and the organization commit owns this tail itself — do not stop at `host.activate` / `commandDrawerOpen`, and do not activate the primary a second time.

### First-open panel warmup

Built-in panels are lazy. Lumiverse preloads the chunk from the host button's
pointerenter / pointerdown / focus so the first open skips `DrawerPanelLoading`.
Canvas buttons are not those host buttons. `tabs/host-preload.ts` relays the
host props (code-only — never `getBuiltInTabRoot`) from mirror, secondary, and
Start-menu intent, and `navigateHostTab` preloads before it clicks or writes
the store. Live-verified on the common strip. See [pitfalls.md](pitfalls.md) §33.

### Mirror active-key rules (taskbar mode)

- The Canvas exclusive key (`_state.activeKey`) drives highlight, header, and toggle-close — host `tabBtnActive` is **not** authoritative (stale after restore, first-tab reset after moves).
- `userPicked` (set on mirror clicks and neighbor adoption; cleared by heal/adopt/restore) blocks `activateMainMirrorFromRestore` from clobbering a user selection mid-session — this was the "moving a tab activates Databank" regression.
- The heal (`reconcileMainMirror`) keeps the exclusive key while its host button is merely `display:none` (mid-move), and only heals from the host when the key's button is truly gone.

See [pitfalls.md](pitfalls.md) §3–§5 for the full failure modes.

## Dual Mode × Configure Tabs (`tabs/configure-*.ts` + `layout/mode-profiles.ts`)

Canvas intercepts "Configure tabs" from Lumiverse's context menu regardless of whether the second drawer is enabled (always-on intercept, started in `setup.ts`). The modal presentation depends on the second-drawer state:

- **Second drawer enabled**: Configure Tabs opens in dual-column mode. The user can reorder tabs across columns, change visibility, swap drawer sides, and apply the change.
- **Second drawer disabled**: Configure Tabs still opens (Canvas modal, not vanilla Lumiverse). The footer toggle lets the user enable the second drawer directly from within the modal.

The host `drawerSettings` are patched in one atomic-like write via `commitConfigureDraft` (see `tabs/configure-commit.ts`).

### Three dual-mode state paths

Canvas maintains three distinct state paths for the second drawer lifecycle:

| Path | When | Source | Behaviour |
|------|------|--------|-----------|
| **First-enable seed** | First time user enables second drawer (no prior dual tabs anywhere) | Live `snapshotLayout()` | Seeds `lastLoaded` with live primary, secondary closed/empty. Runs **before** `setSettings`. |
| **Re-enable dual restore** | User re-enables after a prior dual session | `dualLayout` slot (persisted, hydrated at boot) | `restoreSingleModeLayout` bootstraps the owned model from the slot. |
| **Single-layout restore** | On disable (off path) | `singleLayout` slot (persisted) → live host | `restoreSingleModeLayout` swaps the owned model to the single layout (reconcile writes host settings) + restores main open/active. |

**Mode layout profiles (2026-08-16, consolidated v2):** each mode keeps its
own saved layout so switching never destroys the other — see
[persistence.md](persistence.md) "Mode Layout Profiles". The session-only
vanilla baseline and dual session profile are **retired**: the slots are the
only mode state. `detachedTabs` writers (`getLiveIdAssignmentEntries`) emit
`tabId` = current live id and `tabTitle` = the model TabKey (authoritative
for restore).

The first-enable seed is implemented in `layout/snapshot.ts` (`seedDualLayoutFromLive`). It is guarded by `hasDetachedTabs()` which checks `lastLoaded` and the dual slot. If either has detached tabs, the seed is skipped — this prevents overwriting real dual tabs on re-enable.

### Conflict rule: slot wins on disable

The **singleLayout slot** (the durable baseline — captured at enable from the same pre-dual state the retired vanilla baseline used to capture) is restored on disable:

| Configure Tabs choice during dual session | Effect on slot | Effect on disable |
|------------------------------------------|----------------|-------------------|
| **Apply** | Slot unchanged | Restore overwrites the Apply with the saved single state |
| **Discard** | Slot unchanged | Restore applies the saved single state (the Discard never wrote anyway) |
| **Cancel** | Slot unchanged | No effect (the user stays in dual) |
| (no dirty draft) | Slot unchanged | Restore applies the saved single state (no dual changes to overwrite) |

**Repeated Apply** in the dual session: each Apply patches the host `drawerSettings` (active dual session only) but does not modify the single slot — the owned-model persist path only writes the slot while the model is single. On disable, the saved single state is restored.

### Teardown + restore ordering

`finishDisable()` (in `settings/second-drawer-mode.ts`) runs the following sequence:

1. Resolve any dirty Configure Apply/Discard/Cancel dialog.
2. Save the `dualLayout` slot from the live owned model (what re-enable restores).
3. Determine the single layout: `singleLayout` slot (freshest) → live host.
4. `setSettings({ secondSidebarEnabled: false })` — feature.apply tears down the secondary sidebar.
5. **`restoreSingleModeLayout(slot)`** — bootstrap the owned model from the slot (reconcile writes host side/tabOrder/hiddenTabIds) + restore main open/active via `restoreMainDrawerFromDom`. Done AFTER teardown so the host tabs are back in main-drawer before the restored primary tab is clicked.
6. Modal refresh from live (existing) — now shows the restored single layout.
7. **Clear baseline on success** — `clearVanillaBaseline()`. On failure (NO-GO / partial), retain the baseline for retry.

### Why baseline wins

### Auto-save behavior (2026-07-12)

Configure Tabs now auto-saves individual edits immediately rather than
waiting for Done. The draft model is retained but commits happen
automatically on toggle hide, swap side, and drag-end (not mid-drag).

| Action | Behavior |
|--------|----------|
| Toggle tab hidden (eye icon) | Draft commits immediately (no Done needed). Core built-in rows (`CORE_HIDE_LOCKED`: profile, presets, loom, characters, personas, branches, spindle, theme, lorebook) are locked unless `coreTabsHidden` is on; the set lives in the `tabs/core-tabs.ts` leaf (OS-mode consumers must not import the store graph). |
| Swap drawer side radio | Draft commits immediately (no Done needed). |
| Drag-end within or between columns | Draft commits immediately (no Done needed). |
| Mid-drag | No draft commit; the previous committed state is unchanged. If drag-tab and drop-tab change order, only the final drop commits. |
| Close modal (X / Escape) | No special behavior — regular draft-based close dialog applies. |
| Enable/disable second drawer | No special behavior — full mode-switch dialog. |

**OS closed-window reflection (2026-09-15):** while `coreTabsHidden` is on (OS mode
forces it), closing a core window dispatches `setClosed` + `setHidden` (hidden last,
so D17's "nothing displayed" survives) and the Configure row shows as hidden. A
genuine hidden→visible transition in a commit emits `setClosed(false)`
(`owned-commit.ts`) so un-hiding brings the window back instead of leaving a
permanently hidden strip button. The sweep guard matters: the commit emits a
`setHidden` intent for every model key on every Apply, so the closed-drop is keyed
on the membership transition, never on "key is in the closed set".

## Live tab-list DnD (`tabs/tab-list-dnd.ts`)

Live strip DnD reorders within a list and moves tabs across drawers; the commit
path (`performDrop` → owned model) is axis-agnostic — all work is geometry.

- **Supported surface:** fine-pointer desktop only. `isLiveTabListDndAllowed()` =
  `!isMobileViewport() && !isPointerResizeActive()` — ≤600px **and** coarse-pointer
  (touch/pen) devices are no-ops, matching the resize-handle policy. Configure
  Tabs modal DnD remains available on those devices.
- **Axis resolution (S8):** `containerAxis(el)` is token-first — `data-strip-axis`
  on the element or nearest ancestor (written by the strip geometry writer) — then
  a horizontal class token, then a guarded `getComputedStyle` row check, default
  `'y'`. Resolved once when the drag geometry cache is built.
- **Horizontal (Top/Bottom):** insertion uses X midpoints/center; overlay hit pads
  swap by axis; adjacent zones select by the split boundary (`seamChoice` — the
  Settings dock makes nearest-center wrong; exact tie → secondary). Since
  2026-09-16 the boundary is the user-draggable drawer split
  (`CanvasSettings.horizontalSplit`): the secondary overlay list spans
  `[edge, split]` and the main section lane starts at the split (list padding,
  same percentage basis as the fixed host width), so the two container rects
  tile exactly and `seamChoice` stays correct at every split value. FLIP
  inverts with `translate(dx, dy)`; the drop-slot spacer holds width + full
  height; edge auto-scroll self-schedules from the drag rAF (a stationary pointer keeps
  scrolling) and stops via the phase guard on drop/cancel.
- **Invalidation:** `invalidateDndGeometry()` (cache = null) is called from
  `reconcileDrawerLocation()` mid-drag and from viewport-cross handlers.
- **Exports kept for tests:** `containerAxis`, `axisMidpoint`, `axisCoordinate`,
  `seamChoice`, `flipDelta`, `settleDestFromButtonRects(..., axis?)` — the
  existing 3-arg call sites and signatures stay byte-identical.
