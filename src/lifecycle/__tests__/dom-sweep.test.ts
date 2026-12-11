import { describe, test, expect } from 'bun:test'
import { sweepCanvasDom } from '../dom-sweep'

function fakeEl(classes: string[], vars: Record<string, string>) {
  const set = new Set(classes)
  const props = new Map(Object.entries(vars))
  return {
    classList: { [Symbol.iterator]: () => set.values(), remove: (c: string) => set.delete(c) } as any,
    style: {
      get length() { return props.size },
      item: (i: number) => [...props.keys()][i],
      removeProperty: (p: string) => props.delete(p),
    },
    set, props,
  }
}

describe('sweepCanvasDom', () => {
  test('removes Canvas sheets, root classes and root vars only', () => {
    const styles = ['sidebar-ux-panel-styles', 'canvas-weaver-lane-styles', 'host-theme', 'lumiverse-x'].map((id) => {
      const s = { id, removed: false, remove() { s.removed = true } }
      return s
    })
    const html = fakeEl(['sidebar-ux-welcome-reflow', 'dark', 'canvas-x'], {
      '--sidebar-ux-content-inset-l': '0px', '--sidebar-ux-secondary-w': '566px', '--lumiverse-primary': 'red',
    })
    const body = fakeEl(['sidebar-ux-mobile-open', 'host'], {})
    const doc = { querySelectorAll: () => styles, documentElement: html, body } as any
    sweepCanvasDom(doc)
    expect(styles.filter((s) => s.removed).map((s) => s.id)).toEqual(['sidebar-ux-panel-styles', 'canvas-weaver-lane-styles'])
    expect([...html.set]).toEqual(['dark'])
    expect([...html.props.keys()]).toEqual(['--lumiverse-primary'])
    expect([...body.set]).toEqual(['host'])
  })
})
