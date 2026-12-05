import { describe, expect, test } from 'bun:test'
import { newOrganizationId, uuidV4FromRandomValues } from '../new-id'
import { setHostBridgeContext } from '../host-bridge'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newOrganizationId', () => {
  test('uses ctx.uuid.v4 when the host provides it', () => {
    setHostBridgeContext({ uuid: { v4: () => 'host-id' } } as any)
    expect(newOrganizationId()).toBe('host-id')
    setHostBridgeContext(null)
  })
  test('falls back to a v4 UUID without a host api', () => {
    setHostBridgeContext(null)
    const a = newOrganizationId(), b = newOrganizationId()
    expect(a).toMatch(V4); expect(b).toMatch(V4); expect(a).not.toBe(b)
  })
  test('local generator is a v4 UUID', () => { expect(uuidV4FromRandomValues()).toMatch(V4) })
})
