import { describe, expect, test } from 'bun:test'
import { SELECTOR_MESSAGE_ROW } from '../selection'

// Minimal is Lumiverse's default chat display mode; /select must see its rows.
describe('/select message row selector', () => {
  test('covers both chat display modes', () => {
    expect(SELECTOR_MESSAGE_ROW).toContain('[data-component="BubbleMessage"]')
    expect(SELECTOR_MESSAGE_ROW).toContain('[data-component="MinimalMessage"]')
  })
})
