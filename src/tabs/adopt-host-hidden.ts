// Carry Lumiverse's own hidden-tab list into Canvas and back.
//
// Lumiverse leaves a tab it hides out of the drawer entirely, so Canvas's
// inventory (which comes from the live drawer buttons) never sees it. A tab
// the member hid in Lumiverse before turning Canvas on was therefore missing
// from Canvas's strips AND from Configure Tabs, with no way to bring it back
// short of turning Canvas off and un-hiding it in Lumiverse.
//
// At boot Canvas now moves that list into its own hidden list and clears
// Lumiverse's copy, so the tab buttons render, Canvas adopts them as hidden
// tabs, and Configure Tabs can show them again. When Canvas is turned off it
// writes its hidden list back, so Lumiverse keeps hiding what the member
// has hidden.
//
// With "Keep all Lumiverse tabs available" on, unhide-vanilla.ts owns the
// list instead: it clears it and shows the tabs.
//
// N1: the list handed back at turn-off is also kept as a marker in
// Lumiverse's drawer settings. A tab in the marker that is missing from
// Lumiverse's list at the next boot was unhidden in Lumiverse while Canvas
// was off, so Canvas unhides it too instead of hiding it again.

import {
  readHostHiddenTabIds,
  readHostReturnedHiddenTabIds,
  writeHostHiddenTabIds,
} from '../dom/host-settings'
import { isCoreTabId } from './core-tabs'
import { dlog } from '../debug/log'
import { currentLifecycleGeneration, isLifecycleCurrent } from '../lifecycle/instance'
import {
  getCanvasHiddenTabIds,
  mergeHiddenTabIdLists,
  normalizeHiddenIds,
  setCanvasHiddenTabIds,
} from './canvas-hidden'
import { syncHiddenTabsFromHost } from './hidden-tabs'

let _pendingReturn: Promise<unknown> = Promise.resolve()

export type AdoptHostHiddenDeps = {
  /** Live read of the "Keep all Lumiverse tabs available" setting. */
  unhideVanillaTabs: () => boolean
}

async function readHostHiddenIds(signal: AbortSignal): Promise<string[]> {
  return normalizeHiddenIds(await readHostHiddenTabIds(signal))
}

const writeHostHiddenIds = writeHostHiddenTabIds

const MODEL_HIDE_POLL_MS = 150
const MODEL_HIDE_TIMEOUT_MS = 15000
// Lumiverse skips its settings reload while it has unsaved settings of its
// own (common right after boot), so the cleared list may not reach its
// drawer. Write it again at these points until the tab buttons show up.
const HOST_REWRITE_AT_MS = [1500, 4000, 8000]

/**
 * Wait for Lumiverse to render the buttons of tabs it just stopped hiding,
 * rewriting the cleared list if it has not. With `hideInModel`, also hide
 * each tab in the owned model, which takes a newly observed tab as visible.
 * Ids that never show up (an extension that is off) stay in Canvas's hidden
 * list only.
 */
export async function waitForHostTabs(
  ids: readonly string[],
  live: () => boolean,
  rewriteHost: () => Promise<unknown>,
  hideInModel = true,
): Promise<void> {
  const pending = new Set(ids)
  const started = Date.now()
  const rewrites = [...HOST_REWRITE_AT_MS]
  let resolvedAny = false
  while (pending.size > 0 && live() && Date.now() - started < MODEL_HIDE_TIMEOUT_MS) {
    await new Promise((resolve) => setTimeout(resolve, MODEL_HIDE_POLL_MS))
    if (!live()) return
    const { dispatchBatch, getHost, getModel } = await import('../recon/dispatch')
    const host = getHost()
    const model = getModel()
    if (!host || !model) continue
    const intents: Array<{ t: 'setHidden'; key: string; hidden: true }> = []
    for (const id of pending) {
      const key = host.findKey(id)
      if (!key) continue
      pending.delete(id)
      resolvedAny = true
      if (hideInModel && !model.hidden.includes(key)) intents.push({ t: 'setHidden', key, hidden: true })
    }
    if (intents.length > 0) {
      try {
        await dispatchBatch(intents)
      } catch (err) {
        dlog('[tabs] adopt host hidden: model hide failed', String(err))
      }
    }
    if (!resolvedAny && rewrites.length > 0 && Date.now() - started >= rewrites[0]!) {
      rewrites.shift()
      dlog('[tabs] adopt host hidden: tabs not rendered yet, writing the cleared list again')
      await rewriteHost()
    }
  }
  if (pending.size > 0) dlog('[tabs] adopt host hidden: not rendered', { ids: [...pending] })
}

/** Unhide each id in the owned model once Canvas can resolve its key. */
async function unhideInModel(ids: readonly string[], live: () => boolean): Promise<void> {
  const pending = new Set(ids)
  const started = Date.now()
  while (pending.size > 0 && live() && Date.now() - started < MODEL_HIDE_TIMEOUT_MS) {
    const { dispatchBatch, getHost, getModel } = await import('../recon/dispatch')
    const host = getHost()
    const model = getModel()
    if (host && model) {
      const intents: Array<{ t: 'setHidden'; key: string; hidden: false }> = []
      for (const id of pending) {
        const key = host.findKey(id)
        if (!key) continue
        pending.delete(id)
        if (model.hidden.includes(key)) intents.push({ t: 'setHidden', key, hidden: false })
      }
      if (intents.length > 0) {
        try {
          await dispatchBatch(intents)
        } catch (err) {
          dlog('[tabs] unhide tabs unhidden while off: model update failed', String(err))
        }
      }
    }
    if (pending.size === 0) break
    await new Promise((resolve) => setTimeout(resolve, MODEL_HIDE_POLL_MS))
  }
}

/**
 * Move Lumiverse's hidden-tab list into Canvas's hidden list once at boot.
 * Returns a stop function that cancels an unfinished read or write.
 */
export function startHostHiddenAdoption(deps: AdoptHostHiddenDeps): () => void {
  const generation = currentLifecycleGeneration()
  const controller = new AbortController()
  const live = () => !controller.signal.aborted && isLifecycleCurrent(generation)

  void (async () => {
    // A write-back from a just-torn-down instance must land first, or this
    // read can miss the list it is about to put back.
    await _pendingReturn
    if (!live() || deps.unhideVanillaTabs()) return
    const hostIds = await readHostHiddenIds(controller.signal)
    if (!live() || deps.unhideVanillaTabs()) return
    let returned: string[] | null = null
    try {
      returned = await readHostReturnedHiddenTabIds(controller.signal)
    } catch {
      returned = null
    }
    if (!live() || deps.unhideVanillaTabs()) return
    if (hostIds.length === 0 && returned === null) return

    // N1: tabs Canvas handed back that Lumiverse no longer hides.
    const hostSet = new Set(hostIds)
    const unhidden = (returned ?? []).filter((id) => !hostSet.has(id))
    const unhiddenSet = new Set(unhidden)

    // Canvas's list first, so the tabs are already hidden for Canvas when
    // Lumiverse renders their buttons and the inventory picks them up.
    setCanvasHiddenTabIds(mergeHiddenTabIdLists(
      getCanvasHiddenTabIds().filter((id) => !unhiddenSet.has(id)),
      hostIds,
    ))
    const ok = await writeHostHiddenIds([], controller.signal, null)
    if (!live()) return
    dlog('[tabs] adopted Lumiverse hidden tabs', { ids: hostIds, unhidden, clearedHost: ok })
    if (unhidden.length > 0) void unhideInModel(unhidden, live)
    if (hostIds.length === 0) return
    try {
      syncHiddenTabsFromHost()
    } catch (err) {
      dlog('[tabs] adopt host hidden: sync failed', String(err))
    }
    if (ok) {
      await waitForHostTabs(hostIds, live, () => writeHostHiddenIds([], controller.signal))
    }
  })().catch((err) => dlog('[tabs] adopt host hidden failed', String(err)))

  return () => controller.abort()
}

/**
 * Teardown: give Lumiverse back the tabs Canvas hides, so turning Canvas off
 * does not reveal them. Skipped while "Keep all Lumiverse tabs available"
 * is on, because that setting asks for an empty list. Must run before the
 * teardown chain resets Canvas's hidden list.
 */
export function returnHiddenTabsToHost(deps: AdoptHostHiddenDeps): void {
  if (deps.unhideVanillaTabs()) return
  // R2-6: Lumiverse never hides its core tabs and ignores them in this list,
  // so a core tab hidden in OS mode is not handed back.
  const ids = getCanvasHiddenTabIds().filter((id) => !isCoreTabId(id))
  if (ids.length === 0) return
  _pendingReturn = writeHostHiddenIds(ids, undefined, ids).then((ok) => {
    dlog('[tabs] returned hidden tabs to Lumiverse', { ids, ok })
  }, () => undefined)
}
