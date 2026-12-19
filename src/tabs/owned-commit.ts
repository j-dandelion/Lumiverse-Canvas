import type { ConfigureDraft } from './configure-model'
import type { Intent } from '../core/intents'
import {
  dispatchBatch,
  getHost,
  getModel,
  captureMainMirrorMoveChrome,
  applyMainMirrorMoveChrome,
  captureSecondaryNeighborForMove,
  applySecondaryNeighborHandoff,
  type MainMirrorMoveChrome,
  type SecondaryMoveChrome,
} from '../recon/dispatch'
import { activeAfterRemoval, sideOfKey, visibleKeys } from '../core/select'
import { isExtensionKey, type TabKey, type Side, type ObservedWorld, type LayoutModel } from '../core/model'
import type { LiveTabId } from '../host/port'
import { dlog, dwarn } from '../debug/log'
import { currentLifecycleGeneration, isLifecycleCurrent } from '../lifecycle/instance'
import { isModeSwitchBarrierActive } from '../settings/mode-transition'

export type OwnedCommitResult =
  | { ok: true }
  | { ok: false; error: string; superseded?: boolean }
export type ActiveSelection = Record<Side, TabKey | null>

/**
 * Cross-side moves a commit implies: desired side differs from the model's
 * current side. Pure — used to plan the DOM placement pass (the reconciler
 * never places in this environment, see commitDraftToOwnedModel) and the
 * taskbar/drawer chrome handoffs.
 */
export function plannedMovesForCommit(
  model: LayoutModel,
  desiredSide: ReadonlyMap<TabKey, Side>,
): { key: TabKey; to: Side }[] {
  const moves: { key: TabKey; to: Side }[] = []
  for (const [key, side] of desiredSide) {
    const current = sideOfKey(model, key)
    if (current && current !== side) moves.push({ key, to: side })
  }
  return moves
}

/**
 * Model-vs-DOM divergence supplement to plannedMovesForCommit: a tab the
 * model ALREADY claims is secondary but that has NO secondary button in the
 * live list (failed boot restore / mid-session placement failure) still
 * needs its DOM placement — otherwise the commit plans no move and the
 * placement pass is skipped, silently leaving the tab in the main drawer
 * ("drag an extension tab to another drawer → it doesn't move in the main
 * UI"). Pure given the resolve/hasButton callbacks, so it is unit-testable
 * without a DOM.
 */
export function missingSecondaryButtonKeys(
  model: LayoutModel,
  desiredSide: ReadonlyMap<TabKey, Side>,
  resolve: (key: TabKey) => LiveTabId | null,
  hasButton: (liveId: LiveTabId) => boolean,
): { key: TabKey; to: Side }[] {
  const missing: { key: TabKey; to: Side }[] = []
  for (const [key, side] of desiredSide) {
    if (side !== 'secondary') continue
    if (sideOfKey(model, key) !== 'secondary') continue
    const liveId = resolve(key)
    if (liveId && !hasButton(liveId)) missing.push({ key, to: 'secondary' })
  }
  return missing
}

/**
 * Commit options.
 *
 * `skipChrome`: the live DnD path captures the taskbar/drawer chrome BEFORE
 * the drop (the mirror neighbor lookup needs the moved host button still
 * visible — onUp hides it before the commit) and applies it after the
 * commit. The commit's own capture would run too late to find the mirror
 * neighbor and would apply the handoffs a second time (double re-assert
 * clicks / double neighbor activation). Configure and mode-switch callers
 * leave this unset and get the internal chrome.
 */
export type OwnedCommitOpts = { skipChrome?: boolean }

/**
 * Convert the existing Configure draft into one owned-model transaction.
 * The draft remains the UI's source while editing; the core model owns the
 * committed state and the host adapter owns every side effect.
 */
export async function commitDraftToOwnedModel(
  draft: ConfigureDraft,
  activeAtGestureStart?: ActiveSelection,
  opts?: OwnedCommitOpts,
): Promise<OwnedCommitResult> {
  // Mode-switch barrier (deep-review H1): a drawer/OS switch owns the model
  // right now — a commit (Configure auto-commit, Done, live DnD) would land
  // a pre-switch draft onto the just-restored model. Drop it as `superseded`;
  // the switch's terminal refreshConfigureDraftFromLive rebuilds draft+base
  // from live. Checked at entry AND again after the rebase await (a commit
  // that started before the barrier must not dispatch intents after it).
  if (isModeSwitchBarrierActive()) {
    return { ok: false, error: 'mode-switch-in-progress', superseded: true }
  }
  const generation = currentLifecycleGeneration()
  const host = getHost()
  if (!host) return { ok: false, error: 'Canvas tab model is not ready.' }

  try {
    const commitBaseModel = getModel()
    // Snapshot the host world before rebase so a later resolution failure
    // can roll back to this exact state (see rollback path below). The
    // rebase at line 29 then reads host.observe() again — it MUST be a
    // fresh call, not the cached snapshot, because the snapshot is the
    // rollback target, not the rebase input.
    const observedBeforeRebase = host.observe()

    // Rebase against the latest host world before translating live ids. This
    // preserves late registrations and host-side reorder changes.
    await dispatchBatch([{ t: 'syncFromHost', observed: host.observe() }])
    const model = getModel()
    if (!model) return { ok: false, error: 'Canvas tab model is not ready.' }
    dlog('[owned-commit] rebased', {
      primary: model.primary,
      secondary: model.secondary,
    })

    const keyFor = (id: string): TabKey | null => host.findKey(id)
    const primary = resolveKeys(draft.primaryIds, keyFor)
    const secondary = resolveKeys(draft.secondaryIds, keyFor)
    const hidden = new Set(resolveKeys([...draft.hiddenIds], keyFor))
    if (primary.length !== draft.primaryIds.length || secondary.length !== draft.secondaryIds.length) {
      // Resolution failure: the rebase already mutated the owned model. Roll
      // it back by re-applying syncFromHost with the pre-rebase snapshot so
      // a transient host race during the open Configure modal cannot
      // corrupt the user's saved layout. Task 11.3 / P2-3.
      dlog('[owned-commit] resolution failed — rolling back rebase', {
        expectedPrimary: draft.primaryIds.length,
        gotPrimary: primary.length,
        expectedSecondary: draft.secondaryIds.length,
        gotSecondary: secondary.length,
      })
      await dispatchBatch([{ t: 'syncFromHost', observed: observedBeforeRebase }])
      return { ok: false, error: 'A tab changed while Configure Tabs was open. Please retry.' }
    }

    const intents: Intent[] = []
    if (draft.drawerSide !== model.side) {
      // Diagnostic: this is the Configure "Swap drawer locations" → host
      // drawer-side write (the same field Lumiverse's own "Drawer side"
      // setting controls). reconcile's diffSide then calls host.setSide.
      dlog('[owned-commit] drawer side swap requested', {
        draftSide: draft.drawerSide,
        modelSide: model.side,
      })
      intents.push({ t: 'swapSides' })
    }

    const desiredSide = new Map<TabKey, Side>()
    for (const key of primary) desiredSide.set(key, 'primary')
    for (const key of secondary) desiredSide.set(key, 'secondary')

    // Move first, without activation. Configure and live DnD intentionally do
    // not select the dropped tab; the reducer handles active handoff.
    for (const [key, side] of desiredSide) {
      const current = sideOfKey(model, key)
      if (current && current !== side) {
        intents.push({
          t: 'move',
          key,
          to: side,
          index: visibleKeys(model, side).length,
          activateDest: false,
        })
      }
    }

    // Reorder against the post-move target. Sequential visible indexes are
    // stable because each item is placed at its final slot.
    // NOTE: the reorder `index` below is a FULL-list index (draft lists
    // include hidden ids) but applyReorder interprets it as a VISIBLE index.
    // When hidden tabs precede a slot, the absolute slot drifts; log the
    // context so any one-slot-low report can be traced to this mismatch.
    dlog('[owned-commit] reorder index context', {
      hiddenCount: hidden.size,
      hiddenKeys: [...hidden],
      primaryCount: primary.length,
      secondaryCount: secondary.length,
      visiblePrimary: model.primary.filter((k) => !hidden.has(k)).length,
      visibleSecondary: model.secondary.filter((k) => !hidden.has(k)).length,
    })
    for (const [side, keys] of [['primary', primary], ['secondary', secondary]] as const) {
      for (let index = 0; index < keys.length; index++) {
        const key = keys[index]!
        intents.push({ t: 'reorder', key, side, index })
      }
    }

    for (const key of [...model.primary, ...model.secondary]) {
      if (draft.organization && !host.findKey(host.resolve(key) ?? '')) continue
      intents.push({ t: 'setHidden', key, hidden: hidden.has(key), ...(model.closeHidden?.includes(key) && model.hidden.includes(key) === hidden.has(key) ? { origin: 'close' as const } : {}) })
    }

    // OS closed-window coherence: un-hiding a tab in Configure that is in the
    // model's OS closed set brings the window back (drop the closed
    // membership) instead of leaving its strip button hidden with no visible
    // state. Keyed on the genuine hidden→visible transition — the sweep above
    // emits setHidden for EVERY key on every save, so keying the drop on
    // "key is closed" alone would un-close every OS window on any Apply.
    for (const key of model.closed) {
      if (draft.organization && !host.findKey(host.resolve(key) ?? '')) continue
      if (model.hidden.includes(key) && !hidden.has(key)) {
        intents.push({ t: 'setClosed', key, closed: false })
      }
    }

    // Activation is part of the same transaction as placement and ordering.
    // Host reconciliation may observe a transient cross-drawer DOM placement;
    // use the owned selection from before that observation and make the
    // resulting selection explicit rather than allowing the host snapshot to
    // choose a default tab.
    if (commitBaseModel) {
      const activeBeforeRebase = activeAtGestureStart ?? (draft.organization ? commitBaseModel.active : activeSelection(observedBeforeRebase))
      for (const source of ['primary', 'secondary'] as const) {
        const active = activeBeforeRebase[source]
        if (!active || hidden.has(active)) continue

        const destination = desiredSide.get(active)
        if (destination === source) {
          intents.push({ t: 'activate', key: active, side: source })
          continue
        }

        if (destination) {
          const replacement = activeAfterRemoval(commitBaseModel, source, active)
          if (replacement && !hidden.has(replacement)) {
            intents.push({ t: 'activate', key: replacement, side: source })
          }
          const destinationActive = activeBeforeRebase[destination]
          if (destinationActive && destinationActive !== active && !hidden.has(destinationActive)) {
            intents.push({ t: 'activate', key: destinationActive, side: destination })
          }
        }
      }
    }

    // Barrier re-check (H1): the rebase above awaited the dispatch queue —
    // a mode switch may have claimed the model mid-flight. Intents would now
    // target the restored model; drop instead (syncFromHost is host-truth,
    // leaving it applied is neutral).
    if (isModeSwitchBarrierActive()) {
      return { ok: false, error: 'mode-switch-in-progress', superseded: true }
    }

    dlog('[owned-commit] dispatching', {
      intents,
      primary,
      secondary,
    })

    // Planned cross-side moves — the DOM placement pass and the taskbar /
    // drawer chrome handoffs (Configure gets the same treatment as
    // right-click and live DnD). Computed from the pre-rebase model: the
    // rebase only mirrors the facade-derived observed world, so sides do
    // not change.
    const plannedMoves = plannedMovesForCommit(commitBaseModel ?? model, desiredSide)

    // Model-vs-DOM divergence heal (2026-08-17): plannedMovesForCommit only
    // compares the MODEL side to the desired side. When the model already
    // claims a tab is in the target side but the DOM never followed (failed
    // boot restore / mid-session placement failure — e.g. an extension tab
    // that was untagged at registration time and got misclassified, leaving
    // its host button visible in the MAIN strip while the model says
    // secondary), the placement pass would be skipped and the move would
    // silently no-op in the main Lumiverse UI ("dragging an extension tab to
    // another drawer doesn't actually move it"; "activating it activates on
    // the drawer it was moved from"). Heal: a tab the model says is
    // secondary but that has NO secondary button in the live list still
    // needs its DOM placement.
    if (typeof document !== 'undefined') {
      try {
        // Heal signal: the tab's ROOT must be in the secondary panel
        // content ([data-canvas-moved]). NOT a button in the secondary
        // list — live DnD parks a main-mirror button in that list mid-drag
        // (same data-tab-id), which would defeat a button-existence check
        // and skip the heal exactly when it is needed.
        const { cssEscape } = await import('../tabs/buttons')
        const { getSecondaryWrapper } = await import('../sidebar/secondary')
        const missing = missingSecondaryButtonKeys(
          model,
          desiredSide,
          (key) => host.resolve(key),
          (liveId) => {
            const content = getSecondaryWrapper()?.querySelector('.sidebar-ux-panel-content')
            return !!content?.querySelector(`[data-canvas-moved="${cssEscape(liveId)}"]`)
          },
        )
        if (missing.length > 0) {
          dlog('[owned-commit] placement pass: model-vs-DOM divergence healed', {
            missing: missing.map((m) => m.key),
          })
          plannedMoves.push(...missing)
        }
      } catch (err) {
        dwarn('[owned-commit] divergence heal failed:', err)
      }
    }

    // Chrome capture BEFORE placement: the moved tab's host button must
    // still be visible (mirror neighbor lookup skips hidden buttons) and
    // the moved button must still be in the secondary list. Skipped when
    // the caller already captured + applies the chrome itself (live DnD —
    // its pre-hide captures are authoritative and would otherwise double-
    // apply the handoffs). Organization commits own the tail themselves
    // (strip DnD is disabled while organization is set), so they still
    // capture the secondary neighbor even with skipChrome.
    const mirrorChrome = new Map<TabKey, MainMirrorMoveChrome>()
    const secondaryChrome = new Map<TabKey, SecondaryMoveChrome>()
    if (!opts?.skipChrome || draft.organization) {
      for (const move of plannedMoves) {
        const liveId = host.resolve(move.key)
        if (!liveId) continue
        if (move.to === 'secondary') {
          mirrorChrome.set(move.key, await captureMainMirrorMoveChrome(liveId, 'secondary'))
        } else {
          secondaryChrome.set(move.key, await captureSecondaryNeighborForMove(liveId))
        }
      }
    }

    // Folder transactions place all live members before publishing ownership.
    // Missing extensions stay as saved members; a failed live placement rolls
    // already placed members back and never commits a successful-looking group.
    if (draft.organization && plannedMoves.length && typeof document !== 'undefined') {
      const drawer = await import('../sidebar/secondary-drawer')
      const { getSecondaryWrapper } = await import('../sidebar/secondary')
      const { cssEscape } = await import('./buttons')
      const placed: typeof plannedMoves = []
      drawer.setSuppressAutoActivation(true)
      try {
        for (const move of plannedMoves) {
          if (!isLifecycleCurrent(generation)) throw new Error('Canvas was disabled during placement.')
          const id = host.resolve(move.key)
          if (!id) continue
          placed.push(move)
          if (move.to === 'secondary') {
            await drawer.assignToSecondary(id, { facadeKey: move.key, openOnClosed: false, setActiveWhenReady: false })
            if (!getSecondaryWrapper()?.querySelector(`[data-canvas-moved="${cssEscape(id)}"]`)) throw new Error(`Could not place ${id} in the second drawer.`)
          } else {
            await drawer.unassignFromSecondary(id)
            if (getSecondaryWrapper()?.querySelector(`[data-canvas-moved="${cssEscape(id)}"]`)) throw new Error(`Could not return ${id} to the main drawer.`)
          }
        }
      } catch (error) {
        for (const move of placed.reverse()) {
          if (!isLifecycleCurrent(generation)) break
          const id = host.resolve(move.key); if (!id) continue
          try { if (move.to === 'secondary') await drawer.unassignFromSecondary(id); else await drawer.assignToSecondary(id, { facadeKey: move.key, openOnClosed: false, setActiveWhenReady: false }) } catch { /* failure remains surfaced, saved organization is unchanged */ }
        }
        if (isLifecycleCurrent(generation)) for (const side of ['primary', 'secondary'] as const) {
          const key = model.active[side], id = key ? host.resolve(key) : null
          if (id) { try { await host.activate(side, id) } catch { /* original placement failure is surfaced */ } }
        }
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      } finally { drawer.setSuppressAutoActivation(false) }
      if (!isLifecycleCurrent(generation) || isModeSwitchBarrierActive()) return { ok: false, error: 'mode-switch-in-progress', superseded: true }
    }
    if (draft.organization) {
      intents.push({ t: 'setOrganization', organization: draft.organization })
      for (const move of plannedMoves) if (model.active.primary === move.key || model.active.secondary === move.key) intents.push({ t: 'activate', key: move.key, side: move.to })
    }
    await dispatchBatch(intents)
    const committed = getModel()
    dlog('[owned-commit] committed', {
      primary: committed?.primary,
      secondary: committed?.secondary,
    })

    // ── DOM placement (2026-07-31) ─────────────────────────────────────
    // The reconciler's placement step is a no-op in this environment: the
    // observed world's `location` is derived from the model itself (the
    // assignment facade), so obs.location never differs from the model side
    // and host.placeTab never fires. Right-click places via placement-first
    // (assignToSecondary/unassignFromSecondary); live DnD got the same in
    // onUp. Configure was the last surface with NO placement — cross-column
    // drags updated the model but the DOM (buttons, roots, mirror) never
    // followed, so the main window showed no change. This pass completes the
    // DOM side for every committed cross-side move. Quiet: never activate
    // the moved tab in the destination (DnD/Configure contract) and never
    // force-open a closed drawer.
    if (!draft.organization && plannedMoves.length > 0 && typeof document !== 'undefined') {
      try {
        const drawer = await import('../sidebar/secondary-drawer')
        drawer.setSuppressAutoActivation(true)
        let placed = 0
        const failed: string[] = []
        try {
          for (const move of plannedMoves) {
            const liveId = host.resolve(move.key)
            if (!liveId) {
              dlog('[owned-commit] placement pass: host.resolve returned null', {
                key: move.key, to: move.to,
              })
              continue
            }
            try {
              if (move.to === 'secondary') {
                await drawer.assignToSecondary(liveId, {
                  facadeKey: move.key,
                  openOnClosed: false,
                  setActiveWhenReady: false,
                })
                if (isExtensionKey(move.key)) {
                  const { getSecondaryWrapper } = await import('../sidebar/secondary')
                  const { cssEscape } = await import('../tabs/buttons')
                  const content = getSecondaryWrapper()?.querySelector('.sidebar-ux-panel-content')
                  const rootPresent = !!content?.querySelector(
                    `[data-canvas-moved="${cssEscape(liveId)}"]`,
                  )
                  if (!rootPresent) {
                    failed.push(move.key)
                    dwarn('[owned-commit] placement returned without secondary root', {
                      key: move.key,
                      liveId,
                      secondaryContentFound: !!content,
                    })
                    continue
                  }
                }
              } else {
                await drawer.unassignFromSecondary(liveId)
              }
              placed++
            } catch (err) {
              failed.push(move.key)
              dwarn('[owned-commit] placement failed for', move.key, String(err))
            }
          }
        } finally {
          drawer.setSuppressAutoActivation(false)
        }
        // Diagnostic: the main-UI DOM follow-up for a Configure commit —
        // placed/failed split proves "the change shows instantly in the main
        // Lumiverse UI" for every committed cross-drawer move.
        dlog('[owned-commit] placement pass', {
          moves: plannedMoves.length,
          placed,
          failed,
          toSecondary: plannedMoves.filter((m) => m.to === 'secondary').map((m) => m.key),
          toPrimary: plannedMoves.filter((m) => m.to === 'primary').map((m) => m.key),
        })
        // assignToSecondary appends; snap the secondary list to the
        // committed model order so placed tabs land at the draft index
        // immediately (otherwise the order only converges on a later sync).
        const modelAfter = getModel()
        if (modelAfter && modelAfter.secondary.length > 0) {
          const { reorderSecondaryTabButtons, secondaryTabButtonsReady } = await import('../tabs/buttons')
          const ids = modelAfter.secondary
            .map(k => host.resolve(k))
            .filter((id): id is LiveTabId => !!id)
          if (secondaryTabButtonsReady(ids)) reorderSecondaryTabButtons(ids)
        }
      } catch (err) {
        dwarn('[owned-commit] placement pass failed:', err)
      }
    }

    // ── Chrome handoffs (Configure parity) ─────────────────────────────
    // Mirror neighbor handoff / content re-assert for moves-to-secondary;
    // secondary neighbor handoff for moves-to-primary. Same helpers the
    // right-click and DnD paths use. Skipped with skipChrome — the DnD
    // caller applies its own (pre-hide) captures after the commit.
    // Organization commits are the exception to skipChrome: strip DnD does
    // not run, so this tail is the only content handoff. host.activate +
    // commandDrawerOpen park once and miss a later host panelContent swap.
    if (draft.organization) {
      if (!isLifecycleCurrent(generation)) return { ok: false, error: 'Canvas was disabled during the edit.', superseded: true }
      const next = getModel()
      const { commandDrawerOpen } = await import('../os/drawer-command')
      if (!isLifecycleCurrent(generation)) return { ok: false, error: 'Canvas was disabled during the edit.', superseded: true }
      for (const move of plannedMoves) {
        const liveId = host.resolve(move.key)
        if (!liveId) continue
        try {
          if (move.to === 'secondary') {
            await applyMainMirrorMoveChrome(
              mirrorChrome.get(move.key) ?? { neighborBtn: null, reassertId: null },
              liveId,
            )
          } else {
            await applySecondaryNeighborHandoff(
              secondaryChrome.get(move.key) ?? { neighborBtn: null },
              liveId,
            )
            // The activate intents above carried this tab's active state into
            // the main drawer, but nothing navigated the host: the main panel
            // kept the previous tab's content under the moved tab's title
            // (2026-12-19, drag from the second drawer to the main strip).
            if (next?.active.primary === move.key) {
              await applyMainMirrorMoveChrome(
                { neighborBtn: null, reassertId: null },
                liveId,
                { allowMovedActive: true },
              )
            }
          }
        } catch (err) {
          dwarn('[owned-commit] chrome handoff failed for', move.key, String(err))
        }
        if (!isLifecycleCurrent(generation)) return { ok: false, error: 'Canvas was disabled during the edit.', superseded: true }
      }
      for (const side of ['primary', 'secondary'] as const) {
        if (next?.folderBrowser?.[side]) {
          if (next.drawers[side].open) commandDrawerOpen(side, true)
          continue
        }
        // Primary content is the mirror tail above. A second host.activate
        // clicks the same host button and can toggle the selection.
        if (side === 'secondary') {
          const key = next?.active.secondary
          const id = key ? host.resolve(key) : null
          if (id && (plannedMoves.length || model.folderBrowser?.secondary)) {
            await host.activate('secondary', id)
            if (!isLifecycleCurrent(generation)) return { ok: false, error: 'Canvas was disabled during the edit.', superseded: true }
          }
        }
        if (next?.drawers[side].open) commandDrawerOpen(side, true)
      }
    } else if (!opts?.skipChrome) {
      for (const move of plannedMoves) {
        const liveId = host.resolve(move.key)
        if (!liveId) continue
        try {
          if (move.to === 'secondary') {
            await applyMainMirrorMoveChrome(
              mirrorChrome.get(move.key) ?? { neighborBtn: null, reassertId: null },
              liveId,
            )
          } else {
            await applySecondaryNeighborHandoff(
              secondaryChrome.get(move.key) ?? { neighborBtn: null },
              liveId,
            )
          }
        } catch (err) {
          dwarn('[owned-commit] chrome handoff failed for', move.key, String(err))
        }
      }
    }

    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function resolveKeys(ids: readonly string[], resolve: (id: string) => TabKey | null): TabKey[] {
  const keys: TabKey[] = []
  for (const id of ids) {
    const key = resolve(id)
    if (key) keys.push(key)
  }
  return keys
}

function activeSelection(world: ObservedWorld): ActiveSelection {
  return {
    primary: world.tabs.find(tab => tab.location === 'primary' && tab.isActiveInPrimary)?.key ?? null,
    secondary: world.tabs.find(tab => tab.location === 'secondary' && tab.isActiveInSecondary)?.key ?? null,
  }
}
