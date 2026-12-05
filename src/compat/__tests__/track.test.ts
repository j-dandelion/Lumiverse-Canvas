import { checkTrack, trackFromBranch } from '../track'

export {}

let passed = 0
let failed = 0
function assert(cond: unknown, msg: string) {
  if (cond) passed++
  else { failed++; console.error('FAIL:', msg) }
}

assert(trackFromBranch('main') === 'main' && trackFromBranch('Staging') === 'staging', 'T1: branch names')
assert(trackFromBranch('bundled') === null && trackFromBranch(null) === null, 'T1b: unknown branches')

assert(checkTrack({ branch: 'staging', backend: '1.3.0' }, 'staging', '1.2.5').status === 'match', 'T2: staging on staging')
const m = checkTrack({ branch: 'main', backend: '1.2.5' }, 'staging', '1.2.5')
assert(m.status === 'mismatch' && m.via === 'branch' && m.lumiverseTrack === 'main', 'T3: staging Canvas on main')
assert(m.status === 'mismatch' && /for Lumiverse staging/.test(m.message) && /runs Lumiverse main/.test(m.message), 'T3b: message')

// Branch wins over version.
assert(checkTrack({ branch: 'staging', backend: '1.0.0' }, 'staging', '1.2.5').status === 'match', 'T4: branch beats version')

// Version fallback when the branch is unknown.
const v1 = checkTrack({ branch: null, backend: '1.2.5' }, 'staging', '1.2.5')
assert(v1.status === 'mismatch' && v1.via === 'version' && /looks like Lumiverse main \(version 1\.2\.5\)/.test(v1.message), 'T5: Docker main looks like main')
assert(checkTrack({ branch: 'bundled', backend: '1.3.0' }, 'staging', '1.2.5').status === 'match', 'T6: bundle ahead of main is staging')
const v2 = checkTrack({ branch: null, backend: '1.3.0' }, 'main', '1.2.5')
assert(v2.status === 'mismatch' && v2.lumiverseTrack === 'staging', 'T7: main Canvas on a newer version')
assert(checkTrack({ branch: 'my-fork', backend: '1.2.4' }, 'main', '1.2.5').status === 'match', 'T8: older version is main')

assert(checkTrack({ branch: null, backend: 'unknown' }).status === 'unknown', 'T9: no branch, no version')
assert(checkTrack(null).status === 'unknown', 'T9b: no info')

console.log(`PASS: ${passed}`)
if (failed) {
  console.log(`FAILED: ${failed}`)
  process.exit(1)
}
