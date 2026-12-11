import { describe, test, expect } from 'bun:test'
import { createHostCenterSync } from '../host-center-sync'
import { DEFAULT_CANVAS_SETTINGS } from '../../types'

/** Fake host store + Canvas settings with the real feedback paths: a host
 *  write notifies subscribers synchronously (Zustand), and a Canvas
 *  chatReflow change calls onCanvasChange (feature apply). */
function harness(init: { host: boolean; chatReflow: boolean; hostBefore?: boolean | null; reflowBefore?: boolean | null }) {
  let host = init.host
  let t = 0
  const subs = new Set<(v: boolean) => void>()
  let settings: any = { ...DEFAULT_CANVAS_SETTINGS, chatReflow: init.chatReflow, hostCenterChatBeforeReflow: init.hostBefore ?? null, chatReflowBeforeHostCenterOff: init.reflowBefore ?? null }
  const log = { hostWrites: [] as boolean[], canvasWrites: 0 }
  const setHost = (v: boolean) => { if (v === host) return; host = v; for (const s of subs) s(v) }
  const sync = createHostCenterSync({
    readHost: () => host,
    writeHost: (v) => { log.hostWrites.push(v); setHost(v) },
    subscribeHost: (cb) => { subs.add(cb); return () => subs.delete(cb) },
    getSettings: () => settings,
    setSettings: (patch) => {
      const prev = settings; settings = { ...settings, ...patch }
      if ('chatReflow' in patch) log.canvasWrites++
      if (prev.chatReflow !== settings.chatReflow) sync.onCanvasChange(prev.chatReflow, settings.chatReflow)
    },
    now: () => t,
    defer: (fn) => fn(),
  })
  const userCanvas = (v: boolean) => { const prev = settings.chatReflow; settings = { ...settings, chatReflow: v }; sync.onCanvasChange(prev, v) }
  return { sync, log, get host() { return host }, get s() { return settings }, userHost: setHost, userCanvas, tick: (ms: number) => { t += ms } }
}

describe('Canvas → host', () => {
  test('host off: Canvas on turns host on, Canvas off reverts it', () => {
    const h = harness({ host: false, chatReflow: false }); h.sync.start()
    h.userCanvas(true)
    expect(h.host).toBe(true); expect(h.s.hostCenterChatBeforeReflow).toBe(false); expect(h.s.chatReflow).toBe(true)
    h.userCanvas(false)
    expect(h.host).toBe(false); expect(h.s.hostCenterChatBeforeReflow).toBeNull()
    expect(h.log.hostWrites).toEqual([true, false])
  })
  test('host already on: stays on both ways, no host writes', () => {
    const h = harness({ host: true, chatReflow: false }); h.sync.start()
    h.userCanvas(true); expect(h.host).toBe(true); expect(h.s.hostCenterChatBeforeReflow).toBe(true)
    h.userCanvas(false); expect(h.host).toBe(true)
    expect(h.log.hostWrites).toEqual([])
  })
})

describe('host → Canvas', () => {
  test('host off turns Canvas off, host on restores it, no write-back', () => {
    const h = harness({ host: true, chatReflow: true, hostBefore: true }); h.sync.start()
    h.userHost(false)
    expect(h.s.chatReflow).toBe(false); expect(h.s.chatReflowBeforeHostCenterOff).toBe(true)
    h.userHost(true)
    expect(h.s.chatReflow).toBe(true); expect(h.s.chatReflowBeforeHostCenterOff).toBeNull()
    expect(h.s.hostCenterChatBeforeReflow).toBe(true)
    expect(h.log.hostWrites).toEqual([])
    // Canvas off later leaves the host on.
    h.userCanvas(false); expect(h.host).toBe(true)
  })
  test('host off while Canvas off: Canvas stays off when host comes back', () => {
    const h = harness({ host: true, chatReflow: false }); h.sync.start()
    h.userHost(false); expect(h.s.chatReflowBeforeHostCenterOff).toBe(false)
    h.userHost(true); expect(h.s.chatReflow).toBe(false); expect(h.log.canvasWrites).toBe(0)
  })
})

describe('echo and boot', () => {
  test('our own host write does not bounce back into Canvas', () => {
    const h = harness({ host: false, chatReflow: false }); h.sync.start()
    h.userCanvas(true)
    expect(h.s.chatReflow).toBe(true); expect(h.s.chatReflowBeforeHostCenterOff).toBeNull()
    expect(h.log.hostWrites.length).toBe(1)
  })
  test('boot with Canvas on and no record adopts the host', () => {
    const h = harness({ host: false, chatReflow: true }); h.sync.start()
    expect(h.host).toBe(true); expect(h.s.hostCenterChatBeforeReflow).toBe(false)
  })
  test('disable reverts host, next boot re-applies', () => {
    const h = harness({ host: false, chatReflow: true }); const stop = h.sync.start()
    stop(); h.sync.revertHostForTeardown(); expect(h.host).toBe(false)
    h.tick(5000); h.sync.start()
    expect(h.host).toBe(true); expect(h.s.chatReflow).toBe(true)
  })
  test('boot after the host was turned off outside Canvas follows the host', () => {
    const h = harness({ host: false, chatReflow: true, hostBefore: true }); h.sync.start()
    expect(h.s.chatReflow).toBe(false); expect(h.s.chatReflowBeforeHostCenterOff).toBe(true); expect(h.host).toBe(false)
  })
})

describe('changes made while no page was open', () => {
  test('R2-3a: host turned back on while closed restores Canvas at boot', () => {
    const h = harness({ host: true, chatReflow: false, reflowBefore: true }); h.sync.start()
    expect(h.s.chatReflow).toBe(true); expect(h.s.chatReflowBeforeHostCenterOff).toBeNull()
    expect(h.s.hostCenterChatBeforeReflow).toBe(true); expect(h.log.hostWrites).toEqual([])
  })
  test('R2-3a: Canvas was already off before the host off: only the record clears', () => {
    const h = harness({ host: true, chatReflow: false, reflowBefore: false }); h.sync.start()
    expect(h.s.chatReflow).toBe(false); expect(h.s.chatReflowBeforeHostCenterOff).toBeNull()
  })
  test('R2-3a: host still off at boot keeps Canvas off and the record', () => {
    const h = harness({ host: false, chatReflow: false, reflowBefore: true }); h.sync.start()
    expect(h.s.chatReflow).toBe(false); expect(h.s.chatReflowBeforeHostCenterOff).toBe(true)
  })
  test('R2-3c: boot waits for the host to load before reconciling', () => {
    let ready: ((v: boolean) => void) | null = null
    let settings: any = { ...DEFAULT_CANVAS_SETTINGS, chatReflow: true, hostCenterChatBeforeReflow: true }
    const writes: boolean[] = []
    const sync = createHostCenterSync({
      readHost: () => null,
      writeHost: (v) => { writes.push(v) },
      subscribeHost: () => () => {},
      getSettings: () => settings,
      setSettings: (patch) => { settings = { ...settings, ...patch } },
      defer: (fn) => fn(),
      whenHostReady: (cb) => { ready = cb; return () => { ready = null } },
    })
    sync.start()
    expect(settings.chatReflow).toBe(true)
    expect(ready).not.toBeNull()
    ready!(true)
    expect(settings.chatReflow).toBe(true); expect(writes).toEqual([])
  })
})
