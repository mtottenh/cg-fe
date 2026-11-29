import { describe, it, expect } from 'vitest'
import { buildLineupView, mapsLabel, matchHasStarted } from '@/utils/lineupView'
import type { MatchLineupPlayer } from '@/stores/lineups'

let n = 0
function row(player: string, source: string, game: number | null, extra: Partial<MatchLineupPlayer> = {}): MatchLineupPlayer {
  n += 1
  return {
    id: `row-${n}`,
    player_id: player,
    source,
    game_number: game,
    is_substitute: false,
    participation_status: 'confirmed',
    was_rostered: true,
    display_name: player,
    ...extra,
  } as MatchLineupPlayer
}

describe('buildLineupView', () => {
  it('shows the declaration until a demo has been processed', () => {
    const view = buildLineupView([row('a', 'declared', null), row('b', 'declared', null)])
    expect(view.mode).toBe('declared')
    expect(view.players.map((p) => p.playerId)).toEqual(['a', 'b'])
    expect(view.players.every((p) => !p.declaredNotPlayed)).toBe(true)
  })

  it('groups demo rows by player, one entry each with the maps they played', () => {
    const view = buildLineupView([
      row('a', 'demo', 2), row('a', 'demo', 1), row('b', 'demo', 1), row('a', 'declared', null),
    ])
    expect(view.mode).toBe('played')
    expect(view.players.map((p) => [p.playerId, p.maps])).toEqual([['a', [1, 2]], ['b', [1]]])
  })

  it('keeps a declared player who appears in no demo, marked as not having played', () => {
    const view = buildLineupView([row('a', 'demo', 1), row('c', 'declared', null)])
    const benched = view.players.find((p) => p.playerId === 'c')!
    expect(benched.declaredNotPlayed).toBe(true)
    expect(benched.maps).toEqual([])
    expect(view.players[view.players.length - 1]!.playerId).toBe('c')
  })

  it('marks a substitute if any of their map rows is one', () => {
    const view = buildLineupView([row('s', 'demo', 1), row('s', 'demo', 2, { is_substitute: true })])
    expect(view.players[0]!.isSubstitute).toBe(true)
  })

  it('is empty for no rows', () => {
    expect(buildLineupView([])).toEqual({ mode: 'declared', players: [] })
  })
})

describe('mapsLabel / matchHasStarted', () => {
  it('labels one or several maps', () => {
    expect(mapsLabel([1])).toBe('Map 1')
    expect(mapsLabel([1, 3])).toBe('Maps 1, 3')
    expect(mapsLabel([])).toBe('')
  })
  it('counts a match as started once it is live', () => {
    expect(matchHasStarted('scheduled')).toBe(false)
    expect(matchHasStarted('pick_ban')).toBe(false)
    expect(matchHasStarted('in_progress')).toBe(true)
    expect(matchHasStarted('completed')).toBe(true)
    expect(matchHasStarted(null)).toBe(false)
  })
})
