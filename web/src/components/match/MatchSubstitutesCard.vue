<template>
  <v-card class="mb-4" data-testid="match-substitutes-card">
    <v-card-title class="d-flex align-center ga-2">
      <v-icon icon="mdi-account-switch" />
      <span>Substitutes</span>
      <v-spacer />
      <v-btn
        v-if="canAdd && !closed"
        size="small"
        color="primary"
        variant="tonal"
        prepend-icon="mdi-account-plus"
        data-testid="add-substitute"
        @click="modalOpen = true"
      >
        {{ admin ? 'Add player to match' : 'Add a substitute' }}
      </v-btn>
    </v-card-title>

    <v-card-text>
      <p v-if="!canAdd && !closed" class="text-body-2 text-medium-emphasis mb-2" data-testid="substitutes-hint">
        Playing as a substitute? Your captain adds you here, for this match only. Then you can
        see the server details and connect.
      </p>
      <p v-else-if="canAdd && !admin && !closed" class="text-body-2 text-medium-emphasis mb-2">
        Add any registered player with a linked Steam ID who is not on the other team. They
        play for you in this match only; your season roster does not change.
      </p>

      <div v-if="store.substitutions.length === 0" class="text-caption text-medium-emphasis">
        No substitutes for this match.
      </div>

      <div
        v-for="sub in store.substitutions"
        :key="sub.id"
        class="mb-2"
        data-testid="substitution-row"
      >
        <div class="d-flex align-center flex-wrap ga-2">
          <v-chip
            :color="getStatusColor(substitutionStatusMap, sub.status)"
            size="x-small"
            variant="tonal"
          >
            {{ statusLabel(sub) }}
          </v-chip>
          <span class="text-body-2" data-testid="substitution-summary">{{ describe(sub) }}</span>
          <v-chip v-if="sub.source !== 'captain'" size="x-small" variant="outlined">
            {{ sub.source === 'console' ? 'server console' : 'organiser' }}
          </v-chip>
          <v-spacer />
          <template v-if="admin && sub.status === 'awaiting_approval'">
            <v-btn
              size="x-small"
              color="success"
              variant="tonal"
              data-testid="substitution-approve"
              @click="act(() => store.approveSubstitution(matchId, sub.id))"
            >
              Approve
            </v-btn>
            <v-btn
              size="x-small"
              color="error"
              variant="tonal"
              data-testid="substitution-reject"
              @click="act(() => store.rejectSubstitution(matchId, sub.id))"
            >
              Reject
            </v-btn>
          </template>
          <v-btn
            v-if="canCancel(sub)"
            aria-label="Cancel substitution"
            title="Cancel substitution"
            icon
            size="x-small"
            variant="text"
            data-testid="substitution-cancel"
            @click="act(() => store.cancelSubstitution(matchId, sub.id))"
          >
            <v-icon size="small">mdi-close</v-icon>
          </v-btn>
        </div>
        <div class="text-caption text-medium-emphasis">
          {{ sub.participant_name }} · from game {{ sub.from_game_number }}
          <template v-if="sub.requested_by_name"> · by {{ sub.requested_by_name }}</template>
          · {{ formatDateTime(sub.created_at) }}
          <template v-if="adminNote(sub)"> · {{ adminNote(sub) }}</template>
        </div>
        <div
          v-for="warning in sub.warnings"
          :key="warning"
          class="text-caption text-warning"
          data-testid="substitution-warning"
        >
          {{ warning }}
        </div>
        <div v-if="sub.failure_reason && sub.status !== 'applied'" class="text-caption text-error">
          {{ sub.failure_reason }}
        </div>
      </div>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mt-2">
        {{ error }}
      </v-alert>
    </v-card-text>

    <SubstitutionModal
      v-model="modalOpen"
      :match-id="matchId"
      :registration-id="admin ? null : registrationId"
      :admin="admin"
      :reason-required="reasonRequired"
      @requested="onRequested"
    />
  </v-card>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { ApiError } from '@/api'
import SubstitutionModal from '@/components/match/SubstitutionModal.vue'
import { useMatchServerStore, type Substitution } from '@/stores/matchServer'
import { formatDateTime } from '@/utils/formatters'
import { getStatusColor, getStatusLabel, substitutionStatusMap } from '@/utils/statusMaps'

const props = defineProps<{
  matchId: string
  /** The viewer's side, when they captain (or delegate for) it. */
  registrationId?: string | null
  /** Whether the viewer may add substitutes (captain, owner, delegate or admin). */
  canAdd: boolean
  /** Organiser view: pick the side, approve/reject, cancel anything. */
  admin?: boolean
  /** The viewer's user id, to offer cancel on their own requests. */
  userId?: string | null
  /** The match is over: show the history only. */
  closed?: boolean
  /** Adding needs a reason (an organiser, once the result is in). */
  reasonRequired?: boolean
}>()

const store = useMatchServerStore()
const modalOpen = ref(false)
const error = ref<string | null>(null)

function load() {
  error.value = null
  store.fetchSubstitutions(props.matchId).catch((e: unknown) => {
    error.value = e instanceof ApiError ? e.detail : 'Failed to load substitutes'
  })
}

onMounted(load)
watch(() => props.matchId, load)

/** "Kongu added", "Kongu in for Wayneo", "Wayneo out (short-handed)". */
function describe(sub: Substitution): string {
  const inName = sub.player_in_name ?? 'a player'
  const outName = sub.player_out_name ?? 'a player'
  switch (sub.kind) {
    case 'add':
      return `${inName} added`
    case 'swap':
      return `${inName} in for ${outName}`
    case 'short':
      return `${outName} out (short-handed)`
    default:
      return `${outName} removed`
  }
}

/** The organiser's free-text note (why they added or removed the player). */
function adminNote(sub: Substitution): string | null {
  return sub.reason ?? null
}

function statusLabel(sub: Substitution): string {
  if (sub.status === 'applying') {
    if (sub.player_in_on_server && sub.player_out_id) return 'Removal at round end'
    if (sub.failure_reason?.includes('halftime')) return 'Applying after halftime'
  }
  return getStatusLabel(substitutionStatusMap, sub.status)
}

function canCancel(sub: Substitution): boolean {
  const open =
    sub.status === 'pending' || sub.status === 'awaiting_approval' || sub.status === 'applying'
  if (!open || sub.player_in_on_server) return false
  return !!props.admin || (!!props.userId && sub.requested_by === props.userId)
}

async function act(fn: () => Promise<void>) {
  error.value = null
  try {
    await fn()
  } catch (e) {
    error.value = e instanceof ApiError ? e.detail : 'That did not work'
  }
}

function onRequested() {
  load()
}
</script>
