/**
 * The veto turn clock, as the turn banner shows it.
 *
 * Pure so the thresholds and formatting are pinned by unit tests rather than
 * by eye.
 */

/** Seconds left at which the clock turns amber, and then red. */
export const WARNING_AT = 60
export const DANGER_AT = 10

/** Seconds left at which a screen reader hears the time (never every second). */
export const ANNOUNCE_AT = [60, 30, 10] as const

/** The turn length when the session does not say (the server default). */
export const DEFAULT_TURN_SECONDS = 300

export type ClockTone = 'normal' | 'warning' | 'danger'

/** "4:07", "0:09". Negative or missing values read as 0:00. */
export function formatClock(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(seconds ?? 0))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

export function clockTone(seconds: number): ClockTone {
  if (seconds <= DANGER_AT) return 'danger'
  if (seconds <= WARNING_AT) return 'warning'
  return 'normal'
}

/** Vuetify colour for a tone. */
export function toneColor(tone: ClockTone): string {
  switch (tone) {
    case 'danger':
      return 'error'
    case 'warning':
      return 'warning'
    default:
      return 'primary'
  }
}

/**
 * How full the bar is: 1 at the start of the turn, 0 when it runs out.
 * Clamped, so a deadline extended past the nominal turn length still reads as full.
 */
export function clockFraction(seconds: number, totalSeconds: number | null | undefined): number {
  const total = totalSeconds && totalSeconds > 0 ? totalSeconds : DEFAULT_TURN_SECONDS
  return Math.min(1, Math.max(0, seconds / total))
}

/**
 * The announcement threshold just crossed, going from `previous` to `current`
 * seconds left, or null. Ticks can skip a second (background tabs), so this
 * looks for a crossing, not an exact hit.
 */
export function crossedThreshold(previous: number | null, current: number): number | null {
  if (previous === null || current >= previous) return null
  for (const t of ANNOUNCE_AT) {
    if (previous > t && current <= t) return t
  }
  return null
}

/** "5 minutes per ban/pick", "90 seconds per ban/pick". */
export function turnLengthLabel(totalSeconds: number | null | undefined): string {
  const total = totalSeconds && totalSeconds > 0 ? totalSeconds : DEFAULT_TURN_SECONDS
  if (total % 60 === 0) {
    const m = total / 60
    return `${m} minute${m === 1 ? '' : 's'} per ban/pick`
  }
  return `${total} seconds per ban/pick`
}

/** Bounds the backend accepts for `settings.veto_turn_seconds`. */
export const MIN_TURN_SECONDS = 30
export const MAX_TURN_SECONDS = 900

type Json = Record<string, unknown>

/** The tournament's stored turn length, or null when it uses the default. */
export function readVetoTurnSeconds(settings: unknown): number | null {
  const v = settings && typeof settings === 'object' ? (settings as Json).veto_turn_seconds : undefined
  return typeof v === 'number' && Number.isInteger(v) ? v : null
}

/**
 * Parse the admin's input: blank → null (use the default), else a whole number
 * of seconds within the accepted range.
 */
export function parseTurnSeconds(raw: string | number | null | undefined): number | null | 'invalid' {
  const text = String(raw ?? '').trim()
  if (!text) return null
  const value = Number(text)
  return Number.isInteger(value) && value >= MIN_TURN_SECONDS && value <= MAX_TURN_SECONDS
    ? value
    : 'invalid'
}

/**
 * The full `settings` object to PATCH with the turn length changed and every
 * other key carried over; null removes the key so the default applies.
 */
export function mergeVetoTurnSeconds(stored: unknown, seconds: number | null): Json {
  const settings: Json = stored && typeof stored === 'object' ? { ...(stored as Json) } : {}
  if (seconds === null) delete settings.veto_turn_seconds
  else settings.veto_turn_seconds = seconds
  return settings
}
