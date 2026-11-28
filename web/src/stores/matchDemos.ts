import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api, getAuthToken } from '@/api'
import { createActionState, unwrapApi, withActionState } from '@/stores/helpers/apiAction'
import type { components } from '@/api/types'

export type MatchDemo = components['schemas']['DemoMatchLinkWithDemoResponse']
export type DemoDownload = components['schemas']['DemoDownloadResponse']

/**
 * The demos recorded for one match, for participants to download from the
 * match page. Separate from the evidence store, which loads the same list
 * with player stats for result review.
 */
export const useMatchDemosStore = defineStore('matchDemos', () => {
  const demos = ref<MatchDemo[]>([])
  const matchId = ref<string | null>(null)

  const fetchState = createActionState()
  const downloadState = createActionState()

  /** Load the demos linked to a match. Needs a login; clears otherwise. */
  async function fetchMatchDemos(id: string): Promise<MatchDemo[]> {
    if (matchId.value !== id) {
      demos.value = []
      matchId.value = id
    }
    if (!getAuthToken()) return demos.value
    return withActionState(
      fetchState,
      async () => {
        const result = await unwrapApi(
          api.GET('/v1/matches/{match_id}/demos', {
            params: { path: { match_id: id }, query: { include_stats: false } },
          })
        )
        // The match may have changed while this was in flight.
        if (matchId.value === id) demos.value = result.data
        return result.data
      },
      'Failed to load the match demos'
    )
  }

  /**
   * A fresh download link for one demo. Links expire after a few minutes,
   * so this is called at the moment the user clicks, never cached.
   */
  async function fetchDemoDownload(demoId: string): Promise<DemoDownload> {
    return withActionState(
      downloadState,
      async () => {
        const result = await unwrapApi(
          api.GET('/v1/demos/{id}/download', { params: { path: { id: demoId } } })
        )
        return result.data
      },
      'Failed to get the demo download link'
    )
  }

  function reset(): void {
    demos.value = []
    matchId.value = null
  }

  return { demos, matchId, fetchState, downloadState, fetchMatchDemos, fetchDemoDownload, reset }
})
