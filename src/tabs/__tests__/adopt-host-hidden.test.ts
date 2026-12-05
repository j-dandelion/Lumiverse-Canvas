// Tabs hidden in Lumiverse before Canvas was on: Canvas takes the list over
// at boot (so the tabs render and Configure Tabs can list them) and hands it
// back when Canvas is turned off.

import { mock } from 'bun:test'

export {}

let passed = 0
let failed = 0
function assert(cond: unknown, msg: string) {
  if (cond) passed++
  else { failed++; console.error('FAIL:', msg) }
}

let _hostHidden: string[] = []
const _writes: string[][] = []
let _liveKeys = new Map<string, string>()
const _dispatched: Array<{ key: string; hidden: boolean }> = []
let _modelHidden: string[] = []

mock.module('../../dom/host-settings', () => ({
  // Lumiverse staging: the store is reachable only through the API fallback here.
  readHostHiddenTabIds: async () => _hostHidden.slice(),
  writeHostHiddenTabIds: async (ids: string[]) => {
    _writes.push(ids.slice())
    _hostHidden = ids.slice()
    return true
  },
}))

mock.module('../hidden-tabs', () => ({ syncHiddenTabsFromHost: () => ({ hiddenIds: [] }) }))

mock.module('../../recon/dispatch', () => ({
  getHost: () => ({ findKey: (id: string) => _liveKeys.get(id) ?? null }),
  getModel: () => ({ hidden: _modelHidden }),
  dispatchBatch: async (intents: Array<{ key: string; hidden: boolean }>) => {
    for (const i of intents) _dispatched.push({ key: i.key, hidden: i.hidden })
  },
}))

const { startHostHiddenAdoption, returnHiddenTabsToHost } = await import('../adopt-host-hidden')
const { getCanvasHiddenTabIds, setCanvasHiddenTabIds } = await import('../canvas-hidden')

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

// A1: host-hidden tabs move into Canvas's list, the host list is cleared,
// and each tab is hidden in the model once its button renders.
{
  _hostHidden = ['council', 'summary']
  setCanvasHiddenTabIds(['weaver'])
  _liveKeys = new Map()
  const stop = startHostHiddenAdoption({ unhideVanillaTabs: () => false })
  await wait(50)
  const ids = getCanvasHiddenTabIds()
  assert(ids.includes('council') && ids.includes('summary') && ids.includes('weaver'),
    `A1: Canvas hidden list merges host ids (${ids.join(',')})`)
  assert(_writes.length === 1 && _writes[0]!.length === 0, 'A1: host list cleared once')
  _liveKeys = new Map([['council', 'builtin:council'], ['summary', 'builtin:summary']])
  await wait(400)
  const keys = _dispatched.filter((d) => d.hidden).map((d) => d.key).sort()
  assert(keys.join(',') === 'builtin:council,builtin:summary', `A1: model hides adopted tabs (${keys.join(',')})`)
  stop()
}

// A2: with "Keep all Lumiverse tabs available" on, adoption leaves the list
// to the unhide feature.
{
  _hostHidden = ['regex']
  _writes.length = 0
  setCanvasHiddenTabIds([])
  const stop = startHostHiddenAdoption({ unhideVanillaTabs: () => true })
  await wait(50)
  assert(_writes.length === 0, 'A2: no host write while unhide is on')
  assert(getCanvasHiddenTabIds().length === 0, 'A2: Canvas list untouched while unhide is on')
  stop()
}

// A3: teardown hands Canvas's hidden list back to Lumiverse.
{
  _writes.length = 0
  setCanvasHiddenTabIds(['council', 'weaver'])
  returnHiddenTabsToHost({ unhideVanillaTabs: () => false })
  await wait(20)
  assert(_writes.length === 1 && _writes[0]!.join(',') === 'council,weaver', 'A3: hidden list written back')
}

// A4: no write-back while unhide is on, or when nothing is hidden.
{
  _writes.length = 0
  setCanvasHiddenTabIds(['council'])
  returnHiddenTabsToHost({ unhideVanillaTabs: () => true })
  setCanvasHiddenTabIds([])
  returnHiddenTabsToHost({ unhideVanillaTabs: () => false })
  await wait(20)
  assert(_writes.length === 0, 'A4: no write-back')
}

// A5: an adoption right after a write-back waits for it, so it reads the
// list that was just put back.
{
  _writes.length = 0
  _hostHidden = []
  _liveKeys = new Map()
  setCanvasHiddenTabIds(['council'])
  returnHiddenTabsToHost({ unhideVanillaTabs: () => false })
  setCanvasHiddenTabIds([])
  const stop = startHostHiddenAdoption({ unhideVanillaTabs: () => false })
  await wait(50)
  assert(getCanvasHiddenTabIds().includes('council'), 'A5: adoption sees the written-back list')
  stop()
}

console.log(`PASS: ${passed}`)
if (failed) {
  console.log(`FAILED: ${failed}`)
  process.exit(1)
}
