import { describe, it, expect } from 'vitest'
import { describeDeliveryHealth, deliveryStatusLabel } from '@/utils/discordDeliveryHealth'
import type { components } from '@/api/types'

type Health = components['schemas']['DiscordDeliveryHealth']

const base: Health = {
  state: 'healthy',
  webhook_broken: false,
  webhook_unreadable: false,
  delivery_paused: false,
  pending_count: 0,
  consecutive_rate_limits: 0,
}

describe('describeDeliveryHealth', () => {
  it('has nothing to add without a health object or a webhook', () => {
    expect(describeDeliveryHealth(null)).toBeNull()
    expect(describeDeliveryHealth({ ...base, state: 'not_configured' })).toBeNull()
    expect(describeDeliveryHealth({ ...base, state: 'off' })).toBeNull()
  })

  it.each([
    ['paused', 'warning', 'paused for the whole site'],
    ['unreadable', 'error', 'can no longer be read'],
    ['idle', 'info', 'Nothing has been posted'],
  ] as const)('%s reads as %s', (state, tone, words) => {
    const s = describeDeliveryHealth({ ...base, state })!
    expect(s.tone).toBe(tone)
    expect(`${s.title} ${s.detail ?? ''}`).toContain(words)
  })

  it('tells a revoked webhook from a deleted one', () => {
    expect(describeDeliveryHealth({ ...base, state: 'broken', broken_reason: 'webhook_unauthorized' })!.title)
      .toBe('Discord no longer accepts this webhook.')
    expect(describeDeliveryHealth({ ...base, state: 'broken', broken_reason: 'webhook_deleted' })!.title)
      .toBe('Discord says this webhook was deleted.')
  })

  it('counts waiting posts', () => {
    expect(describeDeliveryHealth({ ...base, pending_count: 1 })!.detail).toBe('1 post is waiting to be sent.')
    expect(describeDeliveryHealth({ ...base, pending_count: 3 })!.detail).toBe('3 posts are waiting to be sent.')
    expect(describeDeliveryHealth({ ...base })!.detail).toBeNull()
  })

  it('reports a healthy channel by its last delivery', () => {
    const s = describeDeliveryHealth({ ...base, last_delivered_at: new Date(Date.now() - 120_000).toISOString() })!
    expect(s.tone).toBe('success')
    expect(s.title).toMatch(/^Last post delivered /)
  })
})

describe('deliveryStatusLabel', () => {
  it('names every status and tolerates unknown ones', () => {
    expect(deliveryStatusLabel('expired')).toEqual({ label: 'Too late', color: 'warning' })
    expect(deliveryStatusLabel('sent').color).toBe('success')
    expect(deliveryStatusLabel('new-thing')).toEqual({ label: 'new-thing', color: 'grey' })
  })
})
