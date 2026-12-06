import type { components } from '@/api/types'
import { passwordCheckStateMap } from '@/utils/statusMaps'

/**
 * Live `sv_password` verification (docs/server-console-design.md, "Password
 * verification"): how the portal's verdict is shown, and when the
 * break-glass re-apply may be offered.
 */

export type PasswordCheck = components['schemas']['PasswordCheckResponse']
export type PasswordCheckState = components['schemas']['PasswordCheckState']
type ReservationStatus = components['schemas']['ReservationStatus']

/** Mirrors the API's bounds (portal-domain `password_check.rs`). */
export const PASSWORD_FIX_MAX_ATTEMPTS = 5
export const PASSWORD_FIX_MAX_TOTAL = 20

export interface PasswordCheckBadge {
  state: PasswordCheckState
  label: string
  color: string
  icon: string
  /** `unsupported` is muted rather than a coloured verdict. */
  variant: 'tonal' | 'outlined'
  tooltip: string
}

/** Time since `iso`: "45s", "3m", "2h", "1d"; empty when absent or invalid. */
export function elapsed(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const seconds = Math.max(0, Math.floor((now.getTime() - t) / 1000))
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  return `${Math.floor(seconds / 86400)}d`
}

/** "45s ago", "3m ago", "2h ago", "1d ago". */
export function relativeAge(iso: string | null | undefined, now: Date = new Date()): string {
  const e = elapsed(iso, now)
  return e ? `${e} ago` : ''
}

function checkedClause(check: PasswordCheck, now: Date): string {
  return check.checked_at ? ` Last checked ${relativeAge(check.checked_at, now)}.` : ''
}

/** The badge for a verdict; null when no reservation holds the server. */
export function passwordCheckBadge(
  check: PasswordCheck | null | undefined,
  now: Date = new Date(),
): PasswordCheckBadge | null {
  if (!check) return null
  const base = passwordCheckStateMap[check.state]
  const badge = {
    state: check.state,
    label: base.label,
    color: base.color,
    icon: base.icon ?? 'mdi-lock',
    variant: 'tonal' as const,
  }
  switch (check.state) {
    case 'ok':
      return {
        ...badge,
        tooltip:
          "The server's live sv_password is the match password players were given." +
          checkedClause(check, now),
      }
    case 'mismatch': {
      const lasting = elapsed(check.mismatch_since, now)
      const since = lasting ? ` for ${lasting}` : ''
      const attempts = `${check.fix_attempts} attempt${check.fix_attempts === 1 ? '' : 's'}`
      const paused =
        check.fix_total >= PASSWORD_FIX_MAX_TOTAL
          ? ` Automatic re-applies have stopped for this match (${check.fix_total} made).`
          : check.fix_attempts >= PASSWORD_FIX_MAX_ATTEMPTS
            ? ` Automatic re-applies are paused after ${check.fix_attempts} in a row.`
            : ''
      const lastFix = check.last_fix_at ? ` Last re-applied ${relativeAge(check.last_fix_at, now)}.` : ''
      return {
        ...badge,
        label: `${base.label}${since} · ${attempts}`,
        tooltip:
          "The server's live sv_password is not the match password: players joining with the " +
          'password the site gave them are refused. The portal re-applies it automatically (at ' +
          `most once a minute, pausing after ${PASSWORD_FIX_MAX_ATTEMPTS} in a row and stopping ` +
          `after ${PASSWORD_FIX_MAX_TOTAL} per match).` +
          paused +
          lastFix +
          ' Use "Re-apply match password" in the console to retry now.',
      }
    }
    case 'unknown':
      return {
        ...badge,
        tooltip:
          'Not checked yet, the agent could not read sv_password, or its last report is over 90 ' +
          'seconds old (agent offline or RCON down).' +
          checkedClause(check, now),
      }
    case 'unsupported':
      return {
        ...badge,
        variant: 'outlined',
        tooltip:
          'This agent is older than 0.4.0: it cannot report or set sv_password, so the portal ' +
          'cannot verify the match password. Update the agent to enable the check.',
      }
  }
}

/** Reservation states in which MatchZy has applied the match password. */
const CHECKABLE: ReadonlySet<ReservationStatus> = new Set(['configuring', 'ready', 'live'])

/**
 * Why the break-glass re-apply cannot be offered right now, or null when it
 * can. Mirrors the API's 409/422 preconditions so the button says why
 * instead of failing.
 */
export function reapplyBlockedReason(input: {
  connected: boolean
  reservationStatus: ReservationStatus | null | undefined
  check: PasswordCheck | null | undefined
}): string | null {
  if (!input.connected) return 'The agent is offline: nothing can be sent to the server.'
  if (!input.reservationStatus || !CHECKABLE.has(input.reservationStatus)) {
    return 'No match is loaded on this server (no configuring, ready or live reservation), so there is no match password to re-apply.'
  }
  if (input.check?.state === 'unsupported') {
    return 'This agent is older than 0.4.0 and cannot set the password. Update the agent first.'
  }
  return null
}
