declare const spindle: any

import { migrateLegacyPayload } from './persist/migration'
import { moveCorruptFile as moveCorruptFileImpl } from './persist/corrupt-file'
import { seedUserConfigFromShared, type ConfigStore } from './persist/user-store'

const LAYOUT_KEY = 'layout.json'
const SETTINGS_KEY = 'settings.json'
const LAYOUT_TMP_KEY = LAYOUT_KEY + '.tmp'
const SETTINGS_TMP_KEY = SETTINGS_KEY + '.tmp'

interface LayoutPayload {
  version: number
  primary?: unknown
  secondary?: unknown
  detachedTabs?: unknown[]
  hiddenTabIds?: string[]
  tabOrder?: string[]
  [key: string]: unknown
}

interface SettingsPayload {
  version: number
  settings: unknown
}

type LoadResult =
  | { status: 'ok'; data: unknown }
  | { status: 'empty' }
  | { status: 'error'; reason: string }

let DEBUG = false
let PERSIST_DEBUG = false

function pblog(...args: unknown[]): void {
  if (!DEBUG && !PERSIST_DEBUG) return
  try {
    spindle.log.info(`[SidebarUX][persist] ${args.map(String).join(' ')}`)
  } catch {
    /* ignore */
  }
}

// Writes are serialized per account: one account's slow disk write must not
// hold up another account's saves or loads.
const saveQueues = new Map<string, Promise<void>>()
function queueFor(userId: string): Promise<void> {
  return saveQueues.get(userId) ?? Promise.resolve()
}

function sharedStore(): ConfigStore {
  return {
    read: (k) => spindle.storage.read(k),
    write: (k, d) => spindle.storage.write(k, d),
    move: (a, b) => spindle.storage.move(a, b),
    delete: (k) => spindle.storage.delete(k),
  }
}

// Config is per account (spindle.userStorage keyed by the sender). The
// shared extension folder is only used when the host gives no sender id,
// which keeps older hosts working as before.
function storeFor(userId: string): ConfigStore {
  if (!userId) return sharedStore()
  return {
    read: (k) => spindle.userStorage.read(k, userId),
    write: (k, d) => spindle.userStorage.write(k, d, userId),
    move: (a, b) => spindle.userStorage.move(a, b, userId),
    delete: (k) => spindle.userStorage.delete(k, userId),
  }
}

// One seeding attempt per account at a time; loads and saves both wait on
// it so a save can never land before (and then be clobbered by) the copy.
const seeding = new Map<string, Promise<void>>()
function ensureSeeded(userId: string, store: ConfigStore): Promise<void> {
  if (!userId) return Promise.resolve()
  let p = seeding.get(userId)
  if (!p) {
    p = seedUserConfigFromShared(sharedStore(), store).then(
      (copied) => {
        if (copied.length > 0) pblog('seeded per-user config from shared', copied.join(','))
      },
      (err: unknown) => {
        // Forget the attempt so the next message retries; this load reports
        // whatever the account's own storage holds.
        seeding.delete(userId)
        pblog('seed per-user config failed', err instanceof Error ? err.message : String(err))
      },
    )
    seeding.set(userId, p)
  }
  return p
}

// The host currently returns a string, but some storage adapters wrap it as
// { data: string }. Keep that contract normalization in one place so normal
// loads and corrupt-file handling consume the same payload shape.
async function readStorageText(store: ConfigStore, key: string): Promise<string | null> {
  const value: unknown = await store.read(key)
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && typeof (value as { data?: unknown }).data === 'string') {
    return (value as { data: string }).data
  }
  return null
}

async function readJsonFile(store: ConfigStore, key: string): Promise<{ data: unknown; bytes: number } | null> {
  let data: string | null
  try {
    data = await readStorageText(store, key)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    // The host rejects with exactly `File not found` for an absent key. Keep
    // that distinct from transient IPC/storage failures so callers return an
    // error and leave the existing file protected by the unarmed write fence.
    if (msg === 'File not found') return null
    throw err
  }
  if (data !== null) return { data, bytes: data.length }
  return null
}

async function atomicWrite(store: ConfigStore, key: string, tmpKey: string, json: string): Promise<void> {
  await store.write(tmpKey, json)
  try {
    await store.move(tmpKey, key)
  } catch (moveErr: unknown) {
    const mmsg = moveErr instanceof Error ? moveErr.message : String(moveErr)
    if (DEBUG || PERSIST_DEBUG) {
      spindle.log.warn(`[SidebarUX] Atomic move failed, falling back to direct write: ${mmsg}`)
    }
    await store.write(key, json)
    try { await store.delete(tmpKey) } catch { /* best-effort */ }
  }
}

function currentVersion(): number { return 2 }

function makePayload(version: number, data: unknown): LoadResult {
  return { status: 'ok', data }
}

function emptyResult(): LoadResult {
  return { status: 'empty' }
}

function errorResult(reason: string): LoadResult {
  return { status: 'error', reason }
}

async function tryMigrateV1ToV2(store: ConfigStore, raw: string): Promise<boolean> {
  const migrated = migrateLegacyPayload(raw)
  if (migrated) {
    const layoutJson = JSON.stringify(migrated.layout, null, 2)
    const settingsJson = JSON.stringify(migrated.settings, null, 2)

    await atomicWrite(store, LAYOUT_KEY, LAYOUT_TMP_KEY, layoutJson)
    await atomicWrite(store, SETTINGS_KEY, SETTINGS_TMP_KEY, settingsJson)
    pblog('v1→v2 migration: wrote layout.json + settings.json')
    return true
  }
  return false
}

async function loadLayout(store: ConfigStore): Promise<LoadResult> {
  try {
    const raw = await readJsonFile(store, LAYOUT_KEY)
    if (!raw) return emptyResult()

    let parsed: any
    try {
      parsed = JSON.parse(raw.data as string)
    } catch (parseErr: unknown) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr)
      if (DEBUG || PERSIST_DEBUG) {
        spindle.log.warn(`[SidebarUX] Failed to parse layout: ${msg}`)
      }
      await moveCorruptFile(store, LAYOUT_KEY, msg)
      return errorResult(`parse failed: ${msg}`)
    }

    if (parsed && typeof parsed === 'object') {
      if (parsed.version === 1 || (parsed.settings !== undefined && parsed.version !== 2)) {
        const migrated = await tryMigrateV1ToV2(store, raw.data as string)
        if (migrated) {
          const fresh = await readJsonFile(store, LAYOUT_KEY)
          if (fresh) {
            try {
              parsed = JSON.parse(fresh.data as string)
            } catch {
              return errorResult('migration succeeded but re-read failed')
            }
          }
        }
      }
      pblog('disk-read layout ok', `bytes=${raw.bytes}`, `version=${parsed?.version ?? '?'}`)
      return makePayload(currentVersion(), parsed)
    }
    pblog('disk-read layout empty-or-missing')
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    pblog('disk-read layout error', msg)
    if (DEBUG) spindle.log.warn(`[SidebarUX] Failed to load layout: ${msg}`)
    return errorResult(`read failed: ${msg}`)
  }
  return emptyResult()
}

async function loadSettings(store: ConfigStore): Promise<LoadResult> {
  try {
    const raw = await readJsonFile(store, SETTINGS_KEY)
    if (!raw) {
      const layoutRaw = await readJsonFile(store, LAYOUT_KEY)
      if (layoutRaw) {
        let parsed: any
        try {
          parsed = JSON.parse(layoutRaw.data as string)
        } catch {
          // corrupted layout handled by loadLayout
        }
        if (parsed && typeof parsed === 'object' && parsed.settings !== undefined) {
          const migrated = await tryMigrateV1ToV2(store, layoutRaw.data as string)
          if (migrated) {
            const fresh = await readJsonFile(store, SETTINGS_KEY)
            if (fresh) {
              try {
                const freshParsed = JSON.parse(fresh.data as string)
                pblog('disk-read settings ok (v1→v2 migrated)')
                return makePayload(currentVersion(), freshParsed)
              } catch {
                return errorResult('migration succeeded but re-read failed')
              }
            }
          }
        }
      }
      pblog('disk-read settings empty-or-missing')
      return emptyResult()
    }

    let parsed: any
    try {
      parsed = JSON.parse(raw.data as string)
    } catch (parseErr: unknown) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr)
      if (DEBUG || PERSIST_DEBUG) {
        spindle.log.warn(`[SidebarUX] Failed to parse settings: ${msg}`)
      }
      await moveCorruptFile(store, SETTINGS_KEY, msg)
      return errorResult(`parse failed: ${msg}`)
    }

    pblog('disk-read settings ok', `bytes=${raw.bytes}`, `version=${parsed?.version ?? '?'}`)
    return makePayload(currentVersion(), parsed)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    pblog('disk-read settings error', msg)
    if (DEBUG) spindle.log.warn(`[SidebarUX] Failed to load settings: ${msg}`)
    return errorResult(`read failed: ${msg}`)
  }
}

async function moveCorruptFile(store: ConfigStore, key: string, reason: string): Promise<void> {
  const newKey = await moveCorruptFileImpl(
    {
      read: (k) => readStorageText(store, k),
      write: (k, contents) => store.write(k, contents),
      move: (from, to) => store.move(from, to),
      delete: (k) => store.delete(k),
    },
    key,
  )
  if (newKey) {
    pblog(`moved corrupt ${key} → ${newKey}`, reason)
    if (DEBUG) {
      spindle.log.warn(`[SidebarUX] Corrupt ${key} preserved as ${newKey}: ${reason}`)
    }
  } else {
    pblog(`failed to move corrupt ${key}`, reason)
  }
}

async function saveLayout(store: ConfigStore, state: any): Promise<void> {
  if (!state || typeof state !== 'object') {
    throw new Error('invalid layout payload (not an object)')
  }
  const json = JSON.stringify(state, null, 2)
  pblog('disk-write layout start', `bytes=${json.length}`)
  try {
    await atomicWrite(store, LAYOUT_KEY, LAYOUT_TMP_KEY, json)
    pblog('disk-write layout ok')
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    pblog('disk-write layout fail', msg)
    if (DEBUG) spindle.log.error(`[SidebarUX] Failed to save layout: ${msg}`)
    // Rethrow so the SAVE_LAYOUT queue ack reports {status:'error'}: a
    // swallowed failure made every write look successful to the frontend's
    // reliability layer, even though nothing reached disk (review B2).
    throw err instanceof Error ? err : new Error(msg)
  }
}

async function saveSettings(store: ConfigStore, state: { version?: number; settings?: unknown }): Promise<void> {
  if (!state || typeof state !== 'object') {
    throw new Error('invalid settings payload (not an object)')
  }
  const json = JSON.stringify(state, null, 2)
  pblog('disk-write settings start', `bytes=${json.length}`)
  try {
    await atomicWrite(store, SETTINGS_KEY, SETTINGS_TMP_KEY, json)
    pblog('disk-write settings ok')
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    pblog('disk-write settings fail', msg)
    if (DEBUG) spindle.log.error(`[SidebarUX] Failed to save settings: ${msg}`)
    // Rethrow so the SAVE_SETTINGS queue ack reports {status:'error'} (review B2).
    throw err instanceof Error ? err : new Error(msg)
  }
}

spindle.onFrontendMessage(async (payload: any, rawUserId?: unknown) => {
  // Every reply goes only to the account that asked. Without a userId the
  // host broadcasts to all accounts, which leaked one account's config into
  // another's open pages.
  const userId = typeof rawUserId === 'string' ? rawUserId : ''
  const store = storeFor(userId)
  const reply = (msg: unknown) => {
    if (userId) spindle.sendToFrontend(msg, userId)
    else spindle.sendToFrontend(msg)
  }
  if (payload.type === 'SET_DEBUG') {
    DEBUG = !!payload.debug
    return
  }
  if (payload.type === 'SET_PERSIST_DEBUG') {
    PERSIST_DEBUG = !!payload.enabled
    pblog('persist-debug', PERSIST_DEBUG ? 'on' : 'off')
    return
  }
  if (payload.type === 'SAVE_LAYOUT') {
    pblog('ipc SAVE_LAYOUT')
    const saveId = typeof payload.saveId === 'number' ? payload.saveId : 0
    await ensureSeeded(userId, store)
    const queued = queueFor(userId)
      .then(() => saveLayout(store, payload.layout))
      .then(() => {
        if (saveId > 0) {
          reply({ type: 'SAVE_LAYOUT_RESULT', saveId, result: { status: 'ok' } })
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        if (DEBUG || PERSIST_DEBUG) {
          spindle.log.warn(`[SidebarUX] Queued layout save failed: ${msg}`)
        }
        if (saveId > 0) {
          reply({ type: 'SAVE_LAYOUT_RESULT', saveId, result: { status: 'error', reason: msg } })
        }
      })
    saveQueues.set(userId, queued)
    await queued
  } else if (payload.type === 'SAVE_SETTINGS') {
    pblog('ipc SAVE_SETTINGS')
    const saveId = typeof payload.saveId === 'number' ? payload.saveId : 0
    await ensureSeeded(userId, store)
    const queued = queueFor(userId)
      .then(() => saveSettings(store, payload.settings))
      .then(() => {
        if (saveId > 0) {
          reply({ type: 'SAVE_SETTINGS_RESULT', saveId, result: { status: 'ok' } })
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        if (DEBUG || PERSIST_DEBUG) {
          spindle.log.warn(`[SidebarUX] Queued settings save failed: ${msg}`)
        }
        if (saveId > 0) {
          reply({ type: 'SAVE_SETTINGS_RESULT', saveId, result: { status: 'error', reason: msg } })
        }
      })
    saveQueues.set(userId, queued)
    await queued
  } else if (payload.type === 'LOAD_LAYOUT') {
    pblog('ipc LOAD_LAYOUT')
    await ensureSeeded(userId, store)
    await queueFor(userId)
    const result = await loadLayout(store)
    const status = result.status
    pblog('ipc LAYOUT_DATA', status)
    reply({ type: 'LAYOUT_DATA', result })
  } else if (payload.type === 'GET_HOST_VERSION') {
    // Lumiverse's branch and version, for the wrong-branch warning.
    let info: unknown = null
    try {
      info = await (spindle as any).version?.getInfo?.()
    } catch (err) {
      if (DEBUG) spindle.log.warn(`[SidebarUX] version.getInfo failed: ${String(err)}`)
    }
    reply({ type: 'HOST_VERSION', info })
  } else if (payload.type === 'SHOW_TRACK_WARNING') {
    const message = typeof payload.message === 'string' ? payload.message : ''
    if (message) {
      ;(spindle as any).toast?.warning?.(message, {
        title: 'Wrong Lumiverse branch',
        duration: 30_000,
        ...(userId ? { userId } : {}),
      })
    }
  } else if (payload.type === 'LOAD_SETTINGS') {
    pblog('ipc LOAD_SETTINGS')
    await ensureSeeded(userId, store)
    await queueFor(userId)
    const result = await loadSettings(store)
    const status = result.status
    pblog('ipc SETTINGS_DATA', status)
    reply({ type: 'SETTINGS_DATA', result })
  }
})
