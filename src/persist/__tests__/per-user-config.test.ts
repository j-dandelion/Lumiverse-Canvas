// Canvas config is per account: two accounts on one server must not share
// layout.json / settings.json, and backend replies must go only to the
// account that asked (finding 5 of the 2026-12-05 staging bug hunt).
import { describe, test, expect } from 'bun:test'
import { seedUserConfigFromShared } from '../user-store'

function memStore(initial: Record<string, string> = {}) {
  const mem = new Map(Object.entries(initial))
  return {
    mem,
    async read(k: string) { if (!mem.has(k)) throw new Error('File not found'); return mem.get(k)! },
    async write(k: string, d: string) { mem.set(k, d) },
    async move(a: string, b: string) { if (mem.has(a)) { mem.set(b, mem.get(a)!); mem.delete(a) } },
    async delete(k: string) { mem.delete(k) },
  }
}

const shared = memStore()
const perUser = new Map<string, ReturnType<typeof memStore>>()
const userFor = (id?: string) => {
  if (!id) throw new Error('userId is required for operator-scoped extensions')
  if (!perUser.has(id)) perUser.set(id, memStore())
  return perUser.get(id)!
}
const sent: Array<{ payload: any; userId?: string }> = []
const handlers: Array<(p: any, u?: string) => Promise<void>> = []

;(globalThis as any).spindle = {
  onFrontendMessage(h: any) { handlers.push(h); return () => {} },
  sendToFrontend(payload: any, userId?: string) { sent.push({ payload, userId }) },
  log: { info() {}, warn() {}, error() {} },
  storage: shared,
  userStorage: {
    read: (k: string, u?: string) => userFor(u).read(k),
    write: (k: string, d: string, u?: string) => userFor(u).write(k, d),
    move: (a: string, b: string, u?: string) => userFor(u).move(a, b),
    delete: (k: string, u?: string) => userFor(u).delete(k),
  },
}

async function dispatch(payload: any, userId?: string) {
  for (const h of handlers) await h(payload, userId)
}
const last = (type: string) => [...sent].reverse().find((m) => m.payload.type === type)

describe('seedUserConfigFromShared', () => {
  test('copies shared files into an empty account', async () => {
    const s = memStore({ 'layout.json': 'L', 'settings.json': 'S' })
    const u = memStore()
    expect(await seedUserConfigFromShared(s, u)).toEqual(['layout.json', 'settings.json'])
    expect(u.mem.get('layout.json')).toBe('L')
    expect(s.mem.has('layout.json')).toBe(true) // shared copy stays for other accounts
  })
  test('never overwrites an account that already has config', async () => {
    const s = memStore({ 'layout.json': 'L', 'settings.json': 'S' })
    const u = memStore({ 'settings.json': 'mine' })
    expect(await seedUserConfigFromShared(s, u)).toEqual([])
    expect(u.mem.get('settings.json')).toBe('mine')
    expect(u.mem.has('layout.json')).toBe(false)
  })
})

describe('backend per-account storage', () => {
  test('accounts keep separate config and get only their own replies', async () => {
    await import('../../backend')
    shared.mem.set('settings.json', JSON.stringify({ version: 2, settings: { legacy: true } }))

    // Account A loads first: seeded once from the legacy shared file.
    await dispatch({ type: 'LOAD_SETTINGS' }, 'A')
    expect(last('SETTINGS_DATA')!.userId).toBe('A')
    expect(last('SETTINGS_DATA')!.payload.result.data.settings.legacy).toBe(true)

    // A saves; B must not see it, and the ack goes only to A.
    await dispatch({ type: 'SAVE_SETTINGS', settings: { version: 2, settings: { who: 'A' } }, saveId: 5 }, 'A')
    expect(last('SAVE_SETTINGS_RESULT')!.userId).toBe('A')
    expect(last('SAVE_SETTINGS_RESULT')!.payload.result.status).toBe('ok')

    await dispatch({ type: 'LOAD_SETTINGS' }, 'B')
    const b = last('SETTINGS_DATA')!
    expect(b.userId).toBe('B')
    expect(b.payload.result.data.settings.who).toBeUndefined()
    expect(b.payload.result.data.settings.legacy).toBe(true)

    await dispatch({ type: 'SAVE_LAYOUT', layout: { version: 2, drawerSide: 'left' }, saveId: 6 }, 'B')
    expect(last('SAVE_LAYOUT_RESULT')!.userId).toBe('B')

    // Nothing was written back to the shared folder.
    expect(JSON.parse(shared.mem.get('settings.json')!).settings.legacy).toBe(true)
    expect(shared.mem.has('layout.json')).toBe(false)
    expect(JSON.parse(perUser.get('A')!.mem.get('settings.json')!).settings.who).toBe('A')
    expect(perUser.get('A')!.mem.has('layout.json')).toBe(false)
    expect(perUser.get('B')!.mem.has('layout.json')).toBe(true)

    // Every reply carried a target account.
    expect(sent.every((m) => typeof m.userId === 'string')).toBe(true)
  })
})
