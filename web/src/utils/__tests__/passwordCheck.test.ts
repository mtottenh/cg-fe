import { describe, it, expect } from 'vitest'
import {
  passwordCheckBadge,
  reapplyBlockedReason,
  elapsed,
  relativeAge,
  type PasswordCheck,
} from '@/utils/passwordCheck'

const NOW = new Date('2026-12-05T20:00:00Z')

function check(overrides: Partial<PasswordCheck> = {}): PasswordCheck {
  return {
    reservation_id: 'res-1',
    state: 'ok',
    checked_at: '2026-12-05T19:59:30Z',
    mismatch_since: null,
    fix_attempts: 0,
    fix_total: 0,
    last_fix_at: null,
    ...overrides,
  }
}

describe('passwordCheckBadge', () => {
  it('renders nothing when no reservation holds the server', () => {
    expect(passwordCheckBadge(null, NOW)).toBeNull()
    expect(passwordCheckBadge(undefined, NOW)).toBeNull()
  })

  it('ok is green and says when it was last checked', () => {
    const b = passwordCheckBadge(check(), NOW)!
    expect(b.color).toBe('success')
    expect(b.label).toBe('Password ok')
    expect(b.tooltip).toContain('Last checked 30s ago')
  })

  it('mismatch is red, says since when and how many attempts', () => {
    const b = passwordCheckBadge(
      check({
        state: 'mismatch',
        mismatch_since: '2026-12-05T19:57:00Z',
        fix_attempts: 2,
        fix_total: 2,
        last_fix_at: '2026-12-05T19:59:00Z',
      }),
      NOW,
    )!
    expect(b.color).toBe('error')
    expect(b.label).toBe('Password MISMATCH for 3m · 2 attempts')
    expect(b.tooltip).toContain('players joining with the password the site gave them are refused')
    expect(b.tooltip).toContain('Last re-applied 1m ago')
    expect(b.tooltip).not.toContain('paused')
  })

  it('mismatch says when the automatic re-applies paused or stopped', () => {
    const paused = passwordCheckBadge(check({ state: 'mismatch', fix_attempts: 5, fix_total: 5 }), NOW)!
    expect(paused.label).toBe('Password MISMATCH · 5 attempts')
    expect(paused.tooltip).toContain('paused after 5 in a row')
    const stopped = passwordCheckBadge(check({ state: 'mismatch', fix_attempts: 1, fix_total: 20 }), NOW)!
    expect(stopped.label).toContain('1 attempt')
    expect(stopped.label).not.toContain('1 attempts')
    expect(stopped.tooltip).toContain('stopped for this match')
  })

  it('unknown is grey and explains the possible causes', () => {
    const b = passwordCheckBadge(check({ state: 'unknown', checked_at: null }), NOW)!
    expect(b.color).toBe('grey')
    expect(b.variant).toBe('tonal')
    expect(b.label).toBe('Password unknown')
    expect(b.tooltip).toContain('over 90 seconds old')
  })

  it('unsupported is muted and says the agent is too old', () => {
    const b = passwordCheckBadge(check({ state: 'unsupported', checked_at: null }), NOW)!
    expect(b.variant).toBe('outlined')
    expect(b.label).toBe('Password: agent too old')
    expect(b.tooltip).toContain('older than 0.4.0')
  })
})

describe('reapplyBlockedReason', () => {
  const live = { connected: true, reservationStatus: 'live' as const, check: check({ state: 'mismatch' }) }

  it('allows the re-apply with a connected agent and a configuring/ready/live reservation', () => {
    expect(reapplyBlockedReason(live)).toBeNull()
    expect(reapplyBlockedReason({ ...live, reservationStatus: 'configuring' })).toBeNull()
    expect(reapplyBlockedReason({ ...live, reservationStatus: 'ready' })).toBeNull()
    // An unknown verdict is no reason to refuse: the agent may still take it.
    expect(reapplyBlockedReason({ ...live, check: check({ state: 'unknown' }) })).toBeNull()
  })

  it('refuses with the agent offline', () => {
    expect(reapplyBlockedReason({ ...live, connected: false })).toContain('agent is offline')
  })

  it('refuses without a live reservation, including a queued pending one', () => {
    expect(reapplyBlockedReason({ ...live, reservationStatus: null, check: null })).toContain('No match is loaded')
    expect(reapplyBlockedReason({ ...live, reservationStatus: 'pending' })).toContain('No match is loaded')
  })

  it('refuses an agent too old to set the password', () => {
    expect(reapplyBlockedReason({ ...live, check: check({ state: 'unsupported' }) })).toContain('older than 0.4.0')
  })
})

describe('relativeAge', () => {
  it('scales seconds to the largest whole unit', () => {
    expect(relativeAge('2026-12-05T19:59:15Z', NOW)).toBe('45s ago')
    expect(relativeAge('2026-12-05T18:00:00Z', NOW)).toBe('2h ago')
    expect(relativeAge('2026-12-03T20:00:00Z', NOW)).toBe('2d ago')
    expect(relativeAge(null, NOW)).toBe('')
  })
})

describe('elapsed', () => {
  it('is the bare duration the mismatch badge says it has lasted', () => {
    expect(elapsed('2026-12-05T19:57:00Z', NOW)).toBe('3m')
    expect(elapsed(undefined, NOW)).toBe('')
    expect(elapsed('not a date', NOW)).toBe('')
  })
})
