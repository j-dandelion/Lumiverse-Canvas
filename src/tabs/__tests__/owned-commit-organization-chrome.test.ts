// Organization commits must settle main-drawer content through the mirror
// chrome tail. host.activate + commandDrawerOpen only parks once and leaves
// the panel empty when the host replaces panelContent after the click.

import { mock } from 'bun:test'
import * as actualButtons from '../../tabs/buttons'
import type { LiveTabId } from '../../host/port'
import type { Side } from '../../core/model'

const calls: string[] = []
const handoffButton = {
  isConnected: true,
  getAttribute: (name: string) => {
    if (name === 'aria-hidden') return 'true'
    if (name === 'title') return 'Profile'
    if (name === 'data-tab-id') return 'h:profile'
    return null
  },
  click: () => { calls.push('rawHostButtonClick') },
}

mock.module('../../sidebar/secondary', () => ({
  getSecondaryWrapper: () => ({
    querySelector: () => ({}),
  }),
  isSecondarySidebarOpen: () => false,
  openSecondarySidebar: () => {},
  closeSecondarySidebar: () => {},
  getSecondaryTabList: () => null,
  getSecondaryDrawer: () => null,
  getSecondaryPanel: () => null,
}))

mock.module('../../sidebar/secondary-drawer', () => ({
  setSuppressAutoActivation: () => {},
  assignToSecondary: async () => { calls.push('assignToSecondary') },
  unassignFromSecondary: async () => {},
  activateSecondaryTab: () => {},
}))

mock.module('../../tabs/buttons', () => ({
  ...actualButtons,
  cssEscape: (id: string) => id,
  findMainTabButton: (id: string) => {
    calls.push(`findMainTabButton:${id}`)
    return id === 'h:profile' ? handoffButton : null
  },
}))

mock.module('../../tabs/host-navigation', () => ({
  navigateHostTab: (id: string, btn: { getAttribute: (name: string) => string | null }) => {
    calls.push(`navigateHostTab:${id}:aria-hidden=${btn?.getAttribute('aria-hidden')}`)
    return true
  },
}))

mock.module('../../sidebar/main-mirror-drawer', () => ({
  onMainMirrorTabActivated: (title?: string, opts?: { open?: boolean }) => {
    calls.push(`onMainMirrorTabActivated:${title ?? 'none'}:open=${opts?.open}`)
  },
}))

const { bootstrap, shutdown, flush, getModel } = await import('../../recon/dispatch')
const { commitDraftToOwnedModel } = await import('../owned-commit')
const { FakeHost } = await import('../../host/fake/implementation')
const { createEmptyModel, builtinKey, extensionKey } = await import('../../core/model')

class CountingHost extends FakeHost {
  activates: string[] = []
  override async activate(side: Side, id: LiveTabId) {
    this.activates.push(`${side}:${id}`)
    return super.activate(side, id)
  }
}

let passed = 0
let failed = 0
function assert(cond: unknown, msg: string) {
  if (cond) passed++
  else { console.error('FAIL:', msg); failed++ }
}

const PROFILE = builtinKey('profile')
const A = extensionKey('ext', 'a')

function live(key: ReturnType<typeof builtinKey>, id: string, location: Side, active = false) {
  return {
    key, liveId: id, location,
    hidden: false,
    activeInPrimary: location === 'primary' && active,
    activeInSecondary: location === 'secondary' && active,
    hasContentRoot: true,
    isBuiltin: key.startsWith('builtin:'),
  }
}

async function commitActivePrimaryToSecondary(skipChrome: boolean) {
  calls.length = 0
  shutdown()
  const host = new CountingHost([
    live(PROFILE, 'h:profile', 'primary'),
    live(A, 'h:a', 'primary', true),
  ])
  bootstrap({
    ...createEmptyModel(),
    primary: [PROFILE, A],
    secondary: [],
    hidden: [],
    active: { primary: A, secondary: null },
  }, host)
  await flush()
  calls.length = 0
  host.activates.length = 0

  const draft = {
    drawerSide: 'left' as const,
    primaryIds: ['h:profile'],
    secondaryIds: ['h:a'],
    builtinOrder: ['h:profile'],
    extensionOrder: ['h:a'],
    hiddenIds: new Set<string>(),
    organization: {
      version: 1 as const,
      primary: [{ type: 'tab' as const, key: PROFILE }],
      secondary: [{ type: 'tab' as const, key: A }],
    },
  }
  const result = await commitDraftToOwnedModel(
    draft,
    { primary: A, secondary: null },
    skipChrome ? { skipChrome: true } : undefined,
  )
  assert(result.ok, `commit ok (skipChrome=${skipChrome}) ${'error' in result ? result.error : ''}`)
  const after = getModel()
  assert(after?.secondary.includes(A) ?? false, 'moved tab is on secondary')
  assert(after?.active.primary === PROFILE, 'model primary handed off to the neighbor')
  const navigations = calls.filter(call => call.startsWith('navigateHostTab:h:profile:'))
  assert(navigations.length === 1, `neighbor navigated once, got ${navigations.length}`)
  assert(!calls.includes('rawHostButtonClick'), 'foldered anchor is not raw-clicked')
  assert(
    calls.includes('onMainMirrorTabActivated:Profile:open=false'),
    `park tail ran with open:false (${calls.filter(c => c.startsWith('onMainMirror')).join(',')})`,
  )
  const primaryActivates = host.activates.filter(entry => entry.startsWith('primary:'))
  assert(
    primaryActivates.length === 1,
    `reconcile activates the neighbor once; the organization loop must not activate it again (${host.activates.join(',')})`,
  )
  shutdown()
}

await commitActivePrimaryToSecondary(false)
await commitActivePrimaryToSecondary(true)

if (failed > 0) {
  console.error(`FAILED: ${failed}`)
  process.exitCode = 1
}
console.log(`PASS: ${passed}/${passed + failed}`)
