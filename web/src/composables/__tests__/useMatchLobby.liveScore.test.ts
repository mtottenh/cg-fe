import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { setActivePinia, createPinia } from 'pinia'

/**
 * `live_score_update` after a finished map carries the series tally
 * (`team1_maps_won` / `team2_maps_won`); per-round updates do not. The
 * tally reaches the match-server store so the page's series score moves
 * without waiting for a match re-read.
 */

type Handlers = Record<string, (msg: unknown) => void>
const socketState = vi.hoisted(() => ({ handlers: {} as Handlers }))

vi.mock('@/composables/useMatchLobbySocket', async () => {
  const { ref } = await import('vue')
  return {
    useMatchLobbySocket: () => ({
      connected: ref(true),
      authenticated: ref(true),
      usingFallback: ref(false),
      role: ref(null),
      connect: vi.fn(),
      disconnect: vi.fn(),
      send: vi.fn(),
      onMessage: (map: Handlers) => {
        socketState.handlers = { ...socketState.handlers, ...map }
      },
      onFallback: () => {},
    }),
  }
})

import { useMatchLobby } from '@/composables/useMatchLobby'
import { useMatchServerStore, type MatchServer } from '@/stores/matchServer'

const matchId = ref<string | null>('match-1')
let lobby!: ReturnType<typeof useMatchLobby>

function mountLobby() {
  matchId.value = 'match-1'
  const app = createApp(
    defineComponent({
      setup() {
        lobby = useMatchLobby(matchId, ref<string | null>('reg-a'))
        return () => h('div')
      },
    }),
  )
  app.mount(document.createElement('div'))
  return () => app.unmount()
}

describe('useMatchLobby live score', () => {
  let unmount: () => void = () => {}

  beforeEach(() => {
    setActivePinia(createPinia())
    socketState.handlers = {}
    const store = useMatchServerStore()
    store.reservation = { status: 'live', is_participant: true } as MatchServer
    unmount = mountLobby()
  })

  afterEach(() => unmount())

  it('a per-round update moves the map score and leaves the series tally alone', () => {
    const store = useMatchServerStore()
    socketState.handlers.live_score_update!({
      type: 'live_score_update',
      map_number: 0,
      team1_score: 7,
      team2_score: 5,
      round_number: 12,
    })

    expect(store.reservation?.live_score).toEqual({ map_number: 0, team1_score: 7, team2_score: 5, round_number: 12 })
    expect(store.mapsWon).toBeNull()
  })

  it('an update after a finished map carries the series tally into the store', () => {
    const store = useMatchServerStore()
    socketState.handlers.live_score_update!({
      type: 'live_score_update',
      map_number: 0,
      team1_score: 13,
      team2_score: 9,
      round_number: 22,
      team1_maps_won: 1,
      team2_maps_won: 0,
    })
    expect(store.mapsWon).toEqual({ team1: 1, team2: 0 })

    socketState.handlers.live_score_update!({
      type: 'live_score_update',
      map_number: 1,
      team1_score: 10,
      team2_score: 13,
      round_number: 23,
      team1_maps_won: 1,
      team2_maps_won: 1,
    })
    expect(store.mapsWon).toEqual({ team1: 1, team2: 1 })

    store.clearMapsWon()
    expect(store.mapsWon).toBeNull()
    expect(store.reservation?.live_score?.map_number).toBe(1)
  })

  it("forgets the old match's lobby when the page moves to another match", async () => {
    socketState.handlers.chat!({
      type: 'chat',
      id: 'c1',
      chat_type: 'all',
      author: { user_id: 'u1', username: 'alice', registration_id: null },
      content: 'gg',
      timestamp: '2026-12-05T20:00:00Z',
    })
    socketState.handlers.spectator_count!({ type: 'spectator_count', count: 4 })
    expect(lobby.chatMessages.value).toHaveLength(1)

    matchId.value = 'match-2'
    await nextTick()

    expect(lobby.chatMessages.value).toHaveLength(0)
    expect(lobby.spectatorCount.value).toBe(0)
  })
})
