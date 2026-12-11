// Organization ids (folders, dividers).
//
// Lumiverse rejects frontend bundles that call the crypto UUID API directly, and
// that API is also undefined on plain-HTTP LAN origins. Prefer the host's
// ctx.uuid (frontend-uuid-v1, spindle-types 0.6.x); otherwise build a v4 UUID
// from crypto.getRandomValues, which works on insecure origins too.

import { getHostBridgeContext } from './host-bridge'

type UuidApi = { v4?: () => string }

export function newOrganizationId(): string {
  const ctx = getHostBridgeContext() as unknown as { uuid?: UuidApi } | null
  try {
    const id = ctx?.uuid?.v4?.()
    if (typeof id === 'string' && id) return id
  } catch { /* fall through to the local generator */ }
  return uuidV4FromRandomValues()
}

export function uuidV4FromRandomValues(): string {
  const bytes = new Uint8Array(16)
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto
  if (c?.getRandomValues) c.getRandomValues(bytes)
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
