// Which Lumiverse branch this Canvas build pairs with, and how to tell when
// it runs against the other one.
//
// Canvas `main` is built for Lumiverse `main`, Canvas `staging` for Lumiverse
// `staging`. Lumiverse reports its branch to extensions
// (spindle.version.getInfo); when it can't (Docker images report null,
// bundled builds report "bundled", forks use their own names), Canvas falls
// back to the version: Lumiverse staging runs ahead of the newest main
// release, so a version above KNOWN_LUMIVERSE_MAIN_VERSION is taken as
// staging. That guess can be wrong right after a main release, so its
// message says it is a guess.

export type CanvasTrack = 'main' | 'staging'

/** The Lumiverse branch this Canvas build is for. Differs per Canvas branch. */
export const CANVAS_TRACK: CanvasTrack = 'staging'

/**
 * Newest Lumiverse main release when this Canvas build was made. Raise it
 * whenever Lumiverse main ships a release, on both Canvas branches.
 */
export const KNOWN_LUMIVERSE_MAIN_VERSION = '1.2.5'

export type HostVersionInfo = { backend?: string | null; branch?: string | null }

export type TrackCheck =
  | { status: 'match'; lumiverseTrack: CanvasTrack; via: 'branch' | 'version' }
  | { status: 'mismatch'; lumiverseTrack: CanvasTrack; via: 'branch' | 'version'; message: string }
  | { status: 'unknown' }

function parseVersion(v: string | null | undefined): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? '').trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return 0
}

export function trackFromBranch(branch: string | null | undefined): CanvasTrack | null {
  const b = String(branch ?? '').trim().toLowerCase()
  if (b === 'main' || b === 'master') return 'main'
  if (b === 'staging') return 'staging'
  return null
}

export function checkTrack(
  info: HostVersionInfo | null | undefined,
  canvasTrack: CanvasTrack = CANVAS_TRACK,
  knownMainVersion: string = KNOWN_LUMIVERSE_MAIN_VERSION,
): TrackCheck {
  if (!info) return { status: 'unknown' }
  let lumiverseTrack = trackFromBranch(info.branch)
  let via: 'branch' | 'version' = 'branch'
  if (!lumiverseTrack) {
    const version = parseVersion(info.backend)
    const known = parseVersion(knownMainVersion)
    if (!version || !known) return { status: 'unknown' }
    lumiverseTrack = compareVersions(version, known) > 0 ? 'staging' : 'main'
    via = 'version'
  }
  if (lumiverseTrack === canvasTrack) return { status: 'match', lumiverseTrack, via }
  const name = (t: CanvasTrack) => (t === 'main' ? 'main' : 'staging')
  const seen = via === 'branch'
    ? `this server runs Lumiverse ${name(lumiverseTrack)}`
    : `this server looks like Lumiverse ${name(lumiverseTrack)} (version ${info.backend})`
  return {
    status: 'mismatch',
    lumiverseTrack,
    via,
    message: `This Canvas build is for Lumiverse ${name(canvasTrack)}, but ${seen}. `
      + `Install Canvas's ${name(lumiverseTrack)} build to avoid broken features.`,
  }
}
