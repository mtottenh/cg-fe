import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api } from '@/api'
import type { components } from '@/api/types'
import {
  aggregateActionStates,
  createActionState,
  unwrapApi,
  unwrapApiOptional,
  withActionState,
} from '@/stores/helpers'

// Use generated types
type MatchServer = components['schemas']['MatchServerResponse']
type LiveScore = components['schemas']['LiveScoreResponse']
type Substitution = components['schemas']['SubstitutionResponse']
type SubstitutionCandidate = components['schemas']['SubstitutionCandidateResponse']
type CreateSubstitution = components['schemas']['CreateSubstitutionRequest']

/** Series tally in maps won, pushed by `live_score_update` after each map. */
interface MapsWon {
  team1: number
  team2: number
}

/**
 * Per-match server reservation state (MatchZy integration §7.2–§7.3).
 * REST-fetched on match load/poll; the veto-lobby websocket pushes
 * `server_assignment_update` / `live_score_update` between polls.
 */
export const useMatchServerStore = defineStore('matchServer', () => {
  const reservation = ref<MatchServer | null>(null)
  const substitutions = ref<Substitution[]>([])
  /** Latest pushed series tally; null until a map finishes on this page. */
  const mapsWon = ref<MapsWon | null>(null)

  const fetchState = createActionState()
  const assignState = createActionState()
  const cancelState = createActionState()
  const substitutionState = createActionState()

  const { loading, error } = aggregateActionStates([
    fetchState,
    assignState,
    cancelState,
    substitutionState,
  ])

  async function fetchMatchServer(matchId: string): Promise<MatchServer | null> {
    return withActionState(
      fetchState,
      async () => {
        // 404 = no reservation — a normal state, not an error.
        const result = await unwrapApiOptional(
          api.GET('/v1/matches/{match_id}/server', {
            params: { path: { match_id: matchId } },
          }),
        )
        reservation.value = result?.data ?? null
        return reservation.value
      },
      'Failed to load server status',
    )
  }

  /** Admin: create/queue a reservation for the match. */
  async function assignServer(matchId: string): Promise<void> {
    return withActionState(
      assignState,
      async () => {
        await unwrapApi(
          api.POST('/v1/matches/{match_id}/server/assign', {
            params: { path: { match_id: matchId } },
          }),
        )
        await fetchMatchServer(matchId)
      },
      'Failed to assign a server',
    )
  }

  /** Admin: cancel the live reservation. */
  async function cancelServer(matchId: string): Promise<void> {
    return withActionState(
      cancelState,
      async () => {
        await unwrapApi(
          api.DELETE('/v1/matches/{match_id}/server', {
            params: { path: { match_id: matchId } },
          }),
        )
        await fetchMatchServer(matchId)
      },
      'Failed to cancel the reservation',
    )
  }

  /** WS `server_assignment_update`: merge status/connect into local state. */
  function applyAssignmentUpdate(update: {
    status: string
    connect?: {
      ip_address: string
      port: number
      connect_password: string
      gotv_port?: number | null
      gotv_password?: string | null
    } | null
    reason?: string | null
  }) {
    const current = reservation.value
    reservation.value = {
      status: update.status as MatchServer['status'],
      failure_reason: update.reason ?? undefined,
      server_name: current?.server_name,
      ip_address: update.connect?.ip_address ?? current?.ip_address,
      port: update.connect?.port ?? current?.port,
      connect_password: update.connect?.connect_password ?? current?.connect_password,
      gotv_port: update.connect?.gotv_port ?? current?.gotv_port,
      gotv_password: update.connect?.gotv_password ?? current?.gotv_password,
      // Unknown viewer = not a participant until the gated REST fetch says
      // otherwise (review minor — spectators must not render connect UI).
      is_participant: current?.is_participant ?? false,
      live_score: current?.live_score,
    }
  }

  /** WS `live_score_update`. */
  function applyLiveScore(score: LiveScore) {
    if (reservation.value) {
      reservation.value = { ...reservation.value, live_score: score }
    }
  }

  /** WS `live_score_update` with `team1_maps_won` / `team2_maps_won`. */
  function applyMapsWon(tally: MapsWon) {
    mapsWon.value = { ...tally }
  }

  /**
   * Drop the pushed tally once the match has been re-read: the API stores
   * the score before broadcasting it, so the read is at least as new, and
   * it also carries admin corrections (a voided or flipped map) that no
   * push announces.
   */
  function clearMapsWon() {
    mapsWon.value = null
  }

  async function fetchSubstitutions(matchId: string): Promise<Substitution[]> {
    return withActionState(
      substitutionState,
      async () => {
        const result = await unwrapApi(
          api.GET('/v1/matches/{match_id}/substitutions', {
            params: { path: { match_id: matchId } },
          }),
        )
        substitutions.value = result.data
        return result.data
      },
      'Failed to load substitutions',
    )
  }

  /**
   * Captain/delegate/admin: add a substitute (the default), swap, or play
   * short. Works before the match too; the first server config lists them.
   */
  async function createSubstitution(
    matchId: string,
    body: CreateSubstitution,
  ): Promise<Substitution> {
    return withActionState(
      substitutionState,
      async () => {
        const result = await unwrapApi(
          api.POST('/v1/matches/{match_id}/substitutions', {
            params: { path: { match_id: matchId } },
            body,
          }),
        )
        await fetchSubstitutions(matchId)
        return result.data
      },
      'Failed to add the substitute',
    )
  }

  /** Registered players the side could add, each with why not if blocked. */
  async function searchSubstitutionCandidates(
    matchId: string,
    registrationId: string,
    q: string,
  ): Promise<SubstitutionCandidate[]> {
    const result = await unwrapApi(
      api.GET('/v1/matches/{match_id}/substitutions/candidates', {
        params: { path: { match_id: matchId }, query: { registration_id: registrationId, q } },
      }),
    )
    return result.data
  }

  /** Admin: approve a substitution waiting under `admin_approval`. */
  async function approveSubstitution(matchId: string, substitutionId: string): Promise<void> {
    return withActionState(
      substitutionState,
      async () => {
        await unwrapApi(
          api.POST('/v1/matches/{match_id}/substitutions/{substitution_id}/approve', {
            params: { path: { match_id: matchId, substitution_id: substitutionId } },
          }),
        )
        await fetchSubstitutions(matchId)
      },
      'Failed to approve the substitution',
    )
  }

  /** Admin: reject a substitution waiting under `admin_approval`. */
  async function rejectSubstitution(matchId: string, substitutionId: string): Promise<void> {
    return withActionState(
      substitutionState,
      async () => {
        await unwrapApi(
          api.POST('/v1/matches/{match_id}/substitutions/{substitution_id}/reject', {
            params: { path: { match_id: matchId, substitution_id: substitutionId } },
          }),
        )
        await fetchSubstitutions(matchId)
      },
      'Failed to reject the substitution',
    )
  }

  async function cancelSubstitution(matchId: string, substitutionId: string): Promise<void> {
    return withActionState(
      substitutionState,
      async () => {
        await unwrapApi(
          api.DELETE('/v1/matches/{match_id}/substitutions/{substitution_id}', {
            params: { path: { match_id: matchId, substitution_id: substitutionId } },
          }),
        )
        await fetchSubstitutions(matchId)
      },
      'Failed to cancel the substitution',
    )
  }

  /** Whether the reservation still expects activity (keeps the WS open). */
  function isActive(): boolean {
    const status = reservation.value?.status
    return status === 'pending' || status === 'configuring' || status === 'ready' || status === 'live'
  }

  function clear() {
    reservation.value = null
    substitutions.value = []
    mapsWon.value = null
  }

  return {
    reservation,
    substitutions,
    mapsWon,
    loading,
    error,
    fetchState,
    assignState,
    cancelState,
    fetchMatchServer,
    assignServer,
    cancelServer,
    fetchSubstitutions,
    createSubstitution,
    searchSubstitutionCandidates,
    approveSubstitution,
    rejectSubstitution,
    cancelSubstitution,
    substitutionState,
    applyAssignmentUpdate,
    applyLiveScore,
    applyMapsWon,
    clearMapsWon,
    isActive,
    clear,
  }
})

export type { LiveScore, MapsWon, MatchServer, Substitution, SubstitutionCandidate }
