// The drawers' desktop widths, as the owned model holds them.
//
// On a phone-sized screen both drawers are drawn full-bleed, which overwrites
// the width CSS variables. Crossing back to desktop has to put the member's
// real widths back. The shells remember the variable from the moment they
// crossed down, but a page that LOADED on a phone never had a desktop value
// to remember, and fell back to the phone width (or a 420px default), which
// the next save then made permanent (Round 2 M5).
//
// Leaf module on purpose: recon/dispatch writes it on every model commit, and
// the shell modules read it synchronously without importing dispatch (which
// would close an import cycle through the shell graph).

let _primary: number | null = null
let _secondary: number | null = null

/** Called by recon/dispatch with each committed model's drawer widths. */
export function noteModelDrawerWidths(primary: number, secondary: number): void {
  if (Number.isFinite(primary) && primary > 0) _primary = primary
  if (Number.isFinite(secondary) && secondary > 0) _secondary = secondary
}

/** The model's width for a drawer, or null before any model was committed. */
export function getModelDrawerWidth(side: 'primary' | 'secondary'): number | null {
  return side === 'primary' ? _primary : _secondary
}

// Set while a drawer's width CSS var holds a phone full-bleed width. The
// var is only put back after the viewport crossing is handled, and a host
// sync in between must not read it as the member's width.
const _phoneWidthActive = { primary: false, secondary: false }

export function setPhoneWidthActive(side: 'primary' | 'secondary', active: boolean): void {
  _phoneWidthActive[side] = active
}

export function isPhoneWidthActive(side: 'primary' | 'secondary'): boolean {
  return _phoneWidthActive[side]
}

export function __resetModelDrawerWidthsForTest(): void {
  _primary = null
  _secondary = null
  _phoneWidthActive.primary = false
  _phoneWidthActive.secondary = false
}
