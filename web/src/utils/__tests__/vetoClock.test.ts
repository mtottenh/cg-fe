import { describe, it, expect } from 'vitest'
import {
  clockFraction, clockTone, crossedThreshold, formatClock, mergeVetoTurnSeconds,
  parseTurnSeconds, readVetoTurnSeconds, toneColor, turnLengthLabel,
} from '@/utils/vetoClock'

describe('formatClock', () => {
  it.each([
    [300, '5:00'], [299, '4:59'], [61, '1:01'], [60, '1:00'], [9, '0:09'], [0, '0:00'], [-4, '0:00'], [null, '0:00'],
  ])('%s → %s', (seconds, text) => {
    expect(formatClock(seconds)).toBe(text)
  })
})

describe('clockTone', () => {
  it('is calm above a minute, amber from 60 s, red from 10 s', () => {
    expect(clockTone(300)).toBe('normal')
    expect(clockTone(61)).toBe('normal')
    expect(clockTone(60)).toBe('warning')
    expect(clockTone(11)).toBe('warning')
    expect(clockTone(10)).toBe('danger')
    expect(clockTone(0)).toBe('danger')
    expect(toneColor('danger')).toBe('error')
    expect(toneColor('warning')).toBe('warning')
  })
})

describe('clockFraction', () => {
  it('drains from 1 to 0 over the turn', () => {
    expect(clockFraction(300, 300)).toBe(1)
    expect(clockFraction(150, 300)).toBe(0.5)
    expect(clockFraction(0, 300)).toBe(0)
  })
  it('clamps, and falls back to the 5-minute default when the session does not say', () => {
    expect(clockFraction(400, 300)).toBe(1)
    expect(clockFraction(-1, 300)).toBe(0)
    expect(clockFraction(150, null)).toBe(0.5)
  })
})

describe('crossedThreshold', () => {
  it('fires once at 60, 30 and 10 seconds, never every second', () => {
    const fired: number[] = []
    let prev: number | null = null
    for (let s = 300; s >= 0; s--) {
      const t = crossedThreshold(prev, s)
      if (t !== null) fired.push(t)
      prev = s
    }
    expect(fired).toEqual([60, 30, 10])
  })
  it('still fires when a background tab skips past the exact second', () => {
    expect(crossedThreshold(62, 57)).toBe(60)
    expect(crossedThreshold(12, 8)).toBe(10)
  })
  it('stays quiet on the first reading and when the clock goes back up (new turn)', () => {
    expect(crossedThreshold(null, 60)).toBeNull()
    expect(crossedThreshold(5, 300)).toBeNull()
  })
})

describe('turnLengthLabel', () => {
  it('reads the session turn length in minutes or seconds', () => {
    expect(turnLengthLabel(300)).toBe('5 minutes per ban/pick')
    expect(turnLengthLabel(60)).toBe('1 minute per ban/pick')
    expect(turnLengthLabel(90)).toBe('90 seconds per ban/pick')
    expect(turnLengthLabel(null)).toBe('5 minutes per ban/pick')
  })
})

describe('veto turn setting', () => {
  it('parses blank as the default and refuses out-of-range or fractional values', () => {
    expect(parseTurnSeconds('')).toBeNull()
    expect(parseTurnSeconds('300')).toBe(300)
    expect(parseTurnSeconds('30')).toBe(30)
    expect(parseTurnSeconds('900')).toBe(900)
    expect(parseTurnSeconds('29')).toBe('invalid')
    expect(parseTurnSeconds('901')).toBe('invalid')
    expect(parseTurnSeconds('120.5')).toBe('invalid')
  })
  it('merges over the stored settings without dropping other keys', () => {
    const stored = { side_selection_mode: 'picker_choice', game_server: { enabled: true } }
    expect(mergeVetoTurnSeconds(stored, 240)).toEqual({ ...stored, veto_turn_seconds: 240 })
    expect(mergeVetoTurnSeconds({ ...stored, veto_turn_seconds: 240 }, null)).toEqual(stored)
    expect(stored).not.toHaveProperty('veto_turn_seconds')
  })
  it('reads only a stored whole number', () => {
    expect(readVetoTurnSeconds({ veto_turn_seconds: 120 })).toBe(120)
    expect(readVetoTurnSeconds({ veto_turn_seconds: '120' })).toBeNull()
    expect(readVetoTurnSeconds(null)).toBeNull()
  })
})
