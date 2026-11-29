import type { MatchLineupPlayer } from '@/stores/lineups'

/** One player in a side's lineup, as the panel shows them. */
export interface LineupPlayerView {
  playerId: string
  /** A row for this player, for the name/avatar lookup. */
  row: MatchLineupPlayer
  /** Maps the player appeared in, ascending (demo rows only). */
  maps: number[]
  isSubstitute: boolean
  /** Declared for the match but in none of the processed demos. */
  declaredNotPlayed: boolean
}

export interface LineupView {
  /**
   * `played` once any map's demo has been processed: the rows come from the
   * demos. `declared` before that: the team's own declaration.
   */
  mode: 'played' | 'declared'
  players: LineupPlayerView[]
}

/** "Map 2" / "Maps 1, 2". */
export function mapsLabel(maps: number[]): string {
  if (maps.length === 0) return ''
  return `${maps.length === 1 ? 'Map' : 'Maps'} ${maps.join(', ')}`
}

/**
 * Who played for a side, one entry per player.
 *
 * The lineup holds one row per player per map for demo-derived rows, plus the
 * declared rows. Once a demo has been processed the demo is the record of who
 * played; declared players who appear in no demo stay listed, marked, so a
 * no-show is visible.
 */
export function buildLineupView(rows: MatchLineupPlayer[]): LineupView {
  const demoRows = rows.filter((r) => r.source === 'demo')
  if (demoRows.length === 0) {
    const seen = new Map<string, LineupPlayerView>()
    for (const r of rows) {
      const existing = seen.get(r.player_id)
      if (existing) {
        if (r.game_number != null && !existing.maps.includes(r.game_number)) {
          existing.maps.push(r.game_number)
          existing.maps.sort((a, b) => a - b)
        }
        existing.isSubstitute ||= r.is_substitute
        continue
      }
      seen.set(r.player_id, {
        playerId: r.player_id,
        row: r,
        maps: r.game_number != null ? [r.game_number] : [],
        isSubstitute: r.is_substitute,
        declaredNotPlayed: false,
      })
    }
    return { mode: 'declared', players: [...seen.values()] }
  }

  const played = new Map<string, LineupPlayerView>()
  for (const r of demoRows) {
    const entry = played.get(r.player_id)
    if (entry) {
      if (r.game_number != null && !entry.maps.includes(r.game_number)) entry.maps.push(r.game_number)
      entry.isSubstitute ||= r.is_substitute
      continue
    }
    played.set(r.player_id, {
      playerId: r.player_id,
      row: r,
      maps: r.game_number != null ? [r.game_number] : [],
      isSubstitute: r.is_substitute,
      declaredNotPlayed: false,
    })
  }
  for (const entry of played.values()) entry.maps.sort((a, b) => a - b)

  const benched: LineupPlayerView[] = []
  const benchedIds = new Set<string>()
  for (const r of rows) {
    if (r.source === 'demo' || played.has(r.player_id) || benchedIds.has(r.player_id)) continue
    benchedIds.add(r.player_id)
    benched.push({
      playerId: r.player_id,
      row: r,
      maps: [],
      isSubstitute: r.is_substitute,
      declaredNotPlayed: true,
    })
  }

  return { mode: 'played', players: [...played.values(), ...benched] }
}

/** Match statuses from which the match counts as started for the lineup panel. */
const STARTED = new Set(['in_progress', 'awaiting_result', 'completed', 'disputed', 'forfeit'])

export function matchHasStarted(status: string | null | undefined): boolean {
  return !!status && STARTED.has(status)
}
