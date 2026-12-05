<template>
  <div>
    <div class="text-subtitle-2 mb-2">Veto History</div>
    <v-timeline density="compact" side="end">
      <v-timeline-item
        v-for="action in actions"
        :key="action.id"
        :dot-color="dotColor(action)"
        size="x-small"
      >
        <div class="d-flex align-center flex-wrap ga-2" data-testid="veto-timeline-row">
          <v-icon :color="dotColor(action)" size="small">{{ actionIcon(action) }}</v-icon>
          <span class="text-body-2">
            <strong>{{ getTeamName(action.performed_by_registration_id) }}</strong>
            {{ actionVerb(action) }}
            <strong>{{ getMapName(action.map_id) }}</strong>
          </span>
          <v-chip v-if="action.was_auto_action" size="x-small" color="warning" variant="tonal">
            Auto
          </v-chip>
        </div>
        <!-- On a pick the side is chosen by the OTHER team, so it is spelled
             out on its own line instead of a chip beside the picker's name
             (which read as "the picker starts on this side"). -->
        <div
          v-if="sideSummary(action)"
          class="text-caption text-medium-emphasis"
          data-testid="veto-timeline-side"
        >
          {{ sideSummary(action) }}
        </div>
      </v-timeline-item>
    </v-timeline>
  </div>
</template>

<script setup lang="ts">
import type { VetoActionResponse, MapStatusResponse } from '@/stores/veto'

const props = defineProps<{
  actions: VetoActionResponse[]
  maps: MapStatusResponse[]
  participant1RegistrationId: string | null | undefined
  participant1Name: string
  participant2RegistrationId: string | null | undefined
  participant2Name: string
  /** Session side mode; in `coin_flip` the side is random, not chosen. */
  sideSelectionMode?: string | null
}>()

function getTeamName(registrationId: string | null | undefined): string {
  if (!registrationId) return 'System'
  if (registrationId === props.participant1RegistrationId) return props.participant1Name
  if (registrationId === props.participant2RegistrationId) return props.participant2Name
  return 'Unknown'
}

const SIDE_LABELS: Record<string, { label: string; opposite: string }> = {
  ct: { label: 'CT', opposite: 'T' },
  t: { label: 'T', opposite: 'CT' },
}

/** The other team in this match, or null when `registrationId` is neither. */
function opponentName(registrationId: string): string | null {
  if (registrationId === props.participant1RegistrationId) return props.participant2Name
  if (registrationId === props.participant2RegistrationId) return props.participant1Name
  return null
}

/**
 * Who chose the starting side for this map and where each team starts.
 * `side_selection` is the chooser's OWN starting side, and the chooser is
 * `side_selected_by_registration_id` (on a pick, normally the picker's
 * opponent). Never guesses: with no recorded chooser or an unrecognised side
 * it only states what is known.
 */
function sideSummary(action: VetoActionResponse): string | null {
  const raw = action.side_selection?.trim()
  if (!raw) {
    return action.action_type === 'decider' ? 'Sides decided by knife round' : null
  }
  const side = SIDE_LABELS[raw.toLowerCase()]
  if (!side) return `Side: ${raw}`
  const chooserId = action.side_selected_by_registration_id
  if (!chooserId) return `Starting side ${side.label} (chooser not recorded)`
  const chooser = getTeamName(chooserId)
  const other = opponentName(chooserId)
  if (props.sideSelectionMode === 'coin_flip') {
    // The backend draws the side at random and attributes it to the picker.
    return other
      ? `Coin flip: ${chooser} start ${side.label} (${other} start ${side.opposite})`
      : `Coin flip: ${chooser} start ${side.label}`
  }
  return other
    ? `${chooser} chose ${side.label} (${other} start ${side.opposite})`
    : `${chooser} chose ${side.label}`
}

function getMapName(mapId: string): string {
  const map = props.maps.find(m => m.map_id === mapId)
  return map?.map_name || mapId
}

function dotColor(action: VetoActionResponse): string {
  if (action.action_type === 'ban') return 'error'
  if (action.action_type === 'pick') return 'success'
  if (action.action_type === 'decider') return 'info'
  return 'grey'
}

function actionIcon(action: VetoActionResponse): string {
  if (action.action_type === 'ban') return 'mdi-close-circle'
  if (action.action_type === 'pick') return 'mdi-check-circle'
  if (action.action_type === 'decider') return 'mdi-star-circle'
  return 'mdi-circle'
}

function actionVerb(action: VetoActionResponse): string {
  if (action.action_type === 'ban') return 'banned'
  if (action.action_type === 'pick') return 'picked'
  if (action.action_type === 'decider') return 'decider:'
  return action.action_type
}
</script>
