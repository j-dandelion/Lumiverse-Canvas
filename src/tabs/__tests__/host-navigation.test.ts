// A visible host click is not proof the tab was selected. The 2026-11-01
// move of Spindle left drawerTab on Profile after Council's button.click()
// returned. The fallback must set the tab without opening a closed drawer.

import { mock } from 'bun:test'
import * as actualStore from '../../store'

type Btn = { getAttribute: (name: string) => string | null; click: () => void }

let drawerTab = 'profile'
const calls: string[] = []
let button: Btn | null = null

mock.module('../../store', () => ({
  ...actualStore,
  findHostStoreApi: () => ({
    getState: () => ({ drawerTab }),
  }),
  callHostStoreAction: (name: string, ...args: unknown[]) => {
    calls.push(`${name}:${String(args[0])}`)
    if (name === 'setDrawerTab' || name === 'openDrawer') {
      drawerTab = String(args[0] === 'ooc' || args[0] === 'feedback' ? 'council' : args[0])
    }
    return true
  },
}))

mock.module('../buttons', () => ({
  findMainTabButton: () => button,
}))

const { navigateHostTab } = await import('../host-navigation')

let passed = 0
let failed = 0
function assert(cond: unknown, msg: string) {
  if (cond) passed++
  else { console.error('FAIL:', msg); failed++ }
}

function visibleButton(click?: () => void): Btn {
  return {
    getAttribute: (name: string) => name === 'aria-hidden' ? null : null,
    click: () => {
      calls.push('click')
      click?.()
    },
  }
}

// Click that does not change drawerTab must setDrawerTab and not openDrawer.
drawerTab = 'profile'
calls.length = 0
button = visibleButton()
assert(navigateHostTab('council', button as unknown as HTMLElement) === true, 'unstuck click returns true via setDrawerTab')
assert(calls.includes('click'), 'visible button is still clicked for host side effects')
assert(calls.includes('setDrawerTab:council'), `setDrawerTab ran (${calls.join(',')})`)
assert(!calls.some(call => call.startsWith('openDrawer:')), `openDrawer was not used (${calls.join(',')})`)
assert(drawerTab === 'council', 'store tab is council')

// A click that already selected the tab must not write the store again.
drawerTab = 'profile'
calls.length = 0
button = visibleButton(() => { drawerTab = 'council' })
assert(navigateHostTab('council', button as unknown as HTMLElement) === true, 'stuck click returns true')
assert(calls.includes('click'), 'successful click still clicks')
assert(!calls.some(call => call.startsWith('setDrawerTab:')), `no store write after a stuck click (${calls.join(',')})`)
assert(!calls.some(call => call.startsWith('openDrawer:')), 'no openDrawer after a stuck click')

// aria-hidden anchors have no click handler; they keep the openDrawer path.
drawerTab = 'profile'
calls.length = 0
button = {
  getAttribute: (name: string) => name === 'aria-hidden' ? 'true' : null,
  click: () => { calls.push('click') },
}
assert(navigateHostTab('theme', button as unknown as HTMLElement) === true, 'hidden anchor returns true')
assert(!calls.includes('click'), 'aria-hidden anchor is not clicked')
assert(calls.includes('openDrawer:theme'), `hidden anchor uses openDrawer (${calls.join(',')})`)

function withWarmup(btn: Btn, tag: string): Btn {
  const wrapped = btn as Btn & { __reactFiber$warm?: unknown }
  wrapped.__reactFiber$warm = {
    memoizedProps: {
      onPointerDown: (event: { isPrimary?: boolean; button?: number; pointerType?: string }) => {
        calls.push(`preload:${tag}:${String(event.isPrimary)}:${String(event.button)}:${String(event.pointerType)}`)
      },
    },
  }
  return wrapped
}

// Chunk warmup must start before either store fallback, and before click.
drawerTab = 'profile'
calls.length = 0
button = withWarmup(visibleButton(), 'council')
assert(navigateHostTab('council', button as unknown as HTMLElement) === true, 'warmed unstuck click returns true')
assert(calls[0] === 'preload:council:true:0:mouse', `preload is first and uses the host hook shape (${calls.join(',')})`)
assert(calls.indexOf('preload:council:true:0:mouse') < calls.indexOf('click'), 'preload runs before click')
assert(calls.indexOf('preload:council:true:0:mouse') < calls.indexOf('setDrawerTab:council'), 'preload runs before setDrawerTab')

drawerTab = 'profile'
calls.length = 0
button = withWarmup({
  getAttribute: (name: string) => name === 'aria-hidden' ? 'true' : null,
  click: () => { calls.push('click') },
}, 'theme')
assert(navigateHostTab('theme', button as unknown as HTMLElement) === true, 'warmed anchor returns true')
assert(calls[0] === 'preload:theme:true:0:mouse', `anchor preload is first (${calls.join(',')})`)
assert(!calls.includes('click'), 'warmed anchor is still not clicked')
assert(calls.indexOf('preload:theme:true:0:mouse') < calls.indexOf('openDrawer:theme'), 'preload runs before openDrawer')

if (failed > 0) {
  console.error(`FAILED: ${failed}`)
  process.exitCode = 1
}
console.log(`PASS: ${passed}/${passed + failed}`)
