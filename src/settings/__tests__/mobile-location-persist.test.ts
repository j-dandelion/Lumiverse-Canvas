import { describe, expect, test } from 'bun:test'
import { getPersistableSettings, getSettings, hydrateSettings, setMobileViewportActive, setSettings } from '../state'

// Settings are shared by every device of an account. The phone stand-in edge
// (LUMI-44) may change what this window shows, never what gets saved.
describe('mobile drawer edge is not persisted over a saved Sides', () => {
  test('cold boot on a phone saves Sides', () => {
    setMobileViewportActive(false)
    hydrateSettings({ taskbarMode: true, moveControlsToOuterEdge: true, drawerLocation: 'sides', lastHorizontalDrawerLocation: 'bottom' })
    setMobileViewportActive(true)
    hydrateSettings({ taskbarMode: true, moveControlsToOuterEdge: true, drawerLocation: 'sides', lastHorizontalDrawerLocation: 'bottom' })
    expect(getSettings().drawerLocation).toBe('bottom')
    setSettings({ chatReflow: false })
    expect(getPersistableSettings().drawerLocation).toBe('sides')
  })
  test('crossing to a phone and back keeps Bottom in this window but saves Sides', () => {
    setMobileViewportActive(false)
    hydrateSettings({ taskbarMode: true, moveControlsToOuterEdge: true, drawerLocation: 'sides', lastHorizontalDrawerLocation: 'bottom' })
    setMobileViewportActive(true)
    expect(getSettings().drawerLocation).toBe('bottom')
    expect(getPersistableSettings().drawerLocation).toBe('sides')
    setMobileViewportActive(false)
    expect(getSettings().drawerLocation).toBe('bottom')
    expect(getPersistableSettings().drawerLocation).toBe('sides')
  })
  test('an explicit Top/Bottom pick on a phone is saved', () => {
    setMobileViewportActive(false)
    hydrateSettings({ taskbarMode: true, moveControlsToOuterEdge: true, drawerLocation: 'sides', lastHorizontalDrawerLocation: 'bottom' })
    setMobileViewportActive(true)
    setSettings({ drawerLocation: 'top' })
    expect(getPersistableSettings().drawerLocation).toBe('top')
    setMobileViewportActive(false)
  })
})
