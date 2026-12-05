// Every chat-column margin rule in the shared reflow sheet must be gated on
// html.sidebar-ux-chat-reflow. An unscoped rule stays live while the sheet is
// kept for welcomeReflow and forces margins to 0px !important, overriding
// Lumiverse's own "Center chat when the sidebar is open" (.chatColumnCentered).
import { test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

test('chat reflow rules are scoped to the chat-reflow root class', () => {
  const src = readFileSync(join(import.meta.dir, '..', 'reflow.ts'), 'utf8')
  const start = src.indexOf('export function injectReflowStyles')
  const sheet = src.slice(start, src.indexOf('\n}\n', start))
  const selectors = sheet.split('\n').filter((l) => l.includes('[class*="_chatColumn_"]'))
  expect(selectors.length).toBeGreaterThan(0)
  for (const line of selectors) expect(line).toContain('html.sidebar-ux-chat-reflow')
})
