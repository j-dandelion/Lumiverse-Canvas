// Per-account storage for Canvas config.
//
// Canvas used to keep layout.json / settings.json in `spindle.storage`, which
// is one folder per extension shared by every account on the server: two
// accounts overwrote each other's drawers, folders and settings. Config now
// lives in `spindle.userStorage`, keyed by the account that sent the IPC
// message. The first time an account loads, whatever was in the old shared
// files is copied in once, so nobody loses their existing setup on upgrade.

import type { Storage } from './corrupt-file'

/** Minimal storage surface Canvas needs (matches corrupt-file's Storage). */
export type ConfigStore = Storage

/** Files copied from the legacy shared folder on an account's first load. */
export const SEEDED_KEYS = ['layout.json', 'settings.json'] as const

function isNotFound(err: unknown): boolean {
  return (err instanceof Error ? err.message : String(err)) === 'File not found'
}

async function readOrNull(store: ConfigStore, key: string): Promise<string | null> {
  try {
    const v: unknown = await store.read(key)
    if (typeof v === 'string') return v
    if (v && typeof v === 'object' && typeof (v as { data?: unknown }).data === 'string') {
      return (v as { data: string }).data
    }
    return null
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
}

/**
 * Copy the legacy shared config into an account's own storage, once.
 *
 * Only runs when the account has none of the config files yet, so an
 * account that already saved is never overwritten. The shared files are
 * left in place: other accounts on the same server seed from them too.
 * Returns the keys that were copied.
 */
export async function seedUserConfigFromShared(
  shared: ConfigStore,
  user: ConfigStore,
  keys: readonly string[] = SEEDED_KEYS,
): Promise<string[]> {
  for (const key of keys) {
    if ((await readOrNull(user, key)) !== null) return []
  }
  const copied: string[] = []
  for (const key of keys) {
    const data = await readOrNull(shared, key)
    if (data === null) continue
    await user.write(key, data)
    copied.push(key)
  }
  return copied
}
