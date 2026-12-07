<template>
  <v-container>
    <ErrorAlert :error="combinedError" retryable @clear="clearError" @retry="fetchAll" />

    <!-- Loading State -->
    <v-skeleton-loader v-if="loading && !match" type="article" class="mb-4" />

    <!-- Content -->
    <template v-else-if="match && tournament">
      <!-- Breadcrumb: league › season › cup › match, and the rare actions -->
      <div class="d-flex align-center justify-space-between mb-4 ga-2">
        <v-breadcrumbs :items="breadcrumbs" class="pa-0" />
        <v-menu v-if="canForfeit">
          <template v-slot:activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" icon variant="text" size="small" aria-label="More actions" data-testid="match-more-actions">
              <v-icon>mdi-dots-horizontal</v-icon>
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item
              prepend-icon="mdi-flag"
              base-color="error"
              title="Forfeit match"
              subtitle="Your opponent is declared the winner"
              data-testid="forfeit-match"
              @click="handleForfeit"
            />
          </v-list>
        </v-menu>
      </div>

      <!-- Match Header: the two teams, when, and where the night is up to -->
      <v-card class="mb-6" data-testid="match-header">
        <v-card-text>
          <v-row align="center">
            <!-- Participant 1 -->
            <v-col cols="12" sm="4" class="text-center">
              <v-avatar size="56" rounded="lg" class="mb-2" color="surface-variant">
                <v-img :alt="match.participant1_name ?? 'Participant 1'" v-if="match.participant1_logo_url" :src="match.participant1_logo_url" />
                <v-icon v-else size="28">mdi-shield-outline</v-icon>
              </v-avatar>
              <h3 class="text-h6" :class="{ 'font-weight-bold text-success': isWinner(match.participant1_registration_id) }">
                <v-icon v-if="isWinner(match.participant1_registration_id)" size="small" color="success" aria-label="Winner">mdi-trophy</v-icon>
                {{ match.participant1_name || 'TBD' }}
              </h3>
              <v-chip v-if="match.participant1_seed" size="small" variant="tonal" class="mt-1">
                Seed #{{ match.participant1_seed }}
              </v-chip>
            </v-col>

            <!-- Score / when / status -->
            <v-col cols="12" sm="4" class="text-center">
              <!-- A forfeit carries a recorded walkover score; it used to
                   render as an unplayed "VS". -->
              <template v-if="match.status === 'completed' || match.status === 'forfeit'">
                <div class="text-h3 font-weight-bold">
                  {{ match.participant1_score }} - {{ match.participant2_score }}
                </div>
              </template>
              <template v-else-if="match.status === 'in_progress'">
                <div class="text-h3 font-weight-bold text-primary" data-testid="match-series-score">
                  {{ liveSeriesScore.participant1 ?? 0 }} - {{ liveSeriesScore.participant2 ?? 0 }}
                </div>
              </template>
              <div v-else class="text-h5 text-medium-emphasis">VS</div>
              <div class="text-subtitle-1 mt-1" data-testid="match-when">{{ whenLine }}</div>
              <div class="text-caption text-medium-emphasis">Round {{ match.round }} · Match #{{ match.match_number }}</div>
              <v-chip
                v-if="match.status === 'completed'" color="success" size="small" class="mt-2"
              >Final</v-chip>
              <v-chip v-else-if="match.status === 'in_progress'" color="primary" size="small" class="mt-2">
                <v-icon start size="small">mdi-circle</v-icon>
                Live
              </v-chip>
              <v-chip v-else :color="getMatchStatusColor(match.status)" size="small" class="mt-2">
                {{ getMatchStatusLabel(match.status) }}
              </v-chip>
            </v-col>

            <!-- Participant 2 -->
            <v-col cols="12" sm="4" class="text-center">
              <v-avatar size="56" rounded="lg" class="mb-2" color="surface-variant">
                <v-img :alt="match.participant2_name ?? 'Participant 2'" v-if="match.participant2_logo_url" :src="match.participant2_logo_url" />
                <v-icon v-else size="28">mdi-shield-outline</v-icon>
              </v-avatar>
              <h3 class="text-h6" :class="{ 'font-weight-bold text-success': isWinner(match.participant2_registration_id) }">
                <v-icon v-if="isWinner(match.participant2_registration_id)" size="small" color="success" aria-label="Winner">mdi-trophy</v-icon>
                {{ match.participant2_name || 'TBD' }}
              </h3>
              <v-chip v-if="match.participant2_seed" size="small" variant="tonal" class="mt-1">
                Seed #{{ match.participant2_seed }}
              </v-chip>
            </v-col>
          </v-row>

          <!-- Per-map results: the primary artifact of a finished series. -->
          <MapResultsSummary
            v-if="match.status === 'completed' && currentResult"
            :claim="currentResult"
            :maps="vetoPickedMaps"
          />

          <!-- Where the night is up to. P-66: `history` feeds the stepper
               the real transition log. -->
          <v-divider class="my-4" />
          <MatchStatusTimeline
            :match="match"
            :scheduling-mode="tournament.scheduling_mode as 'live' | 'self_scheduled' | 'hybrid'"
            :history="statusHistory"
            :veto-configured="!!tournament.default_map_veto_format"
            embedded
          />
        </v-card-text>
      </v-card>

      <!-- Now: the one thing this phase asks of the viewer, first and framed -->
      <div v-if="nowHeading" class="now-card mb-6" data-testid="now-card">
        <div class="text-caption text-uppercase font-weight-medium now-eyebrow">Now</div>
        <h2 class="text-h5 mb-4">{{ nowHeading }}</h2>
        <p v-if="nowNote" class="text-body-2 text-medium-emphasis mb-4" data-testid="now-note">
          {{ nowNote }}
        </p>

      <!-- Scheduling Panel (for self-scheduled matches, includes calendar overlay) -->
      <MatchSchedulingPanel
        v-if="showSchedulingPanel"
        :tournament="tournament"
        :match="match"
        :active-proposal="activeProposal"
        :is-proposer="isProposer"
        :is-own-team="isOwnTeamProposal"
        :can-act="canSchedule"
        :can-propose="canPropose"
        :loading="schedulingLoading"
        :suggested-times="suggestedTimes"
        :opponent-player-id="opponentPlayerId"
        class="mb-6"
        @propose="handlePropose"
        @accept="handleAccept"
        @reject="handleReject"
        @counter="handleCounter"
        @withdraw="handleWithdraw"
      />

      <!-- Check-in Panel (when scheduled or check-in is open) -->
      <v-card v-if="showCheckInPanel" class="mb-6">
        <v-card-title>
          <v-icon start>mdi-checkbox-marked-circle-outline</v-icon>
          Match Check-in
        </v-card-title>
        <v-card-text>
          <p class="mb-4">
            Both participants need to check in before the match can begin.
          </p>
          <!-- Deadline + consequence: players need to know by WHEN and what
               happens if they miss it. -->
          <v-alert
            v-if="match.scheduled_at"
            type="info"
            variant="tonal"
            density="compact"
            class="mb-4"
          >
            <template v-if="checkInCountdown">
              Match starts in <strong>{{ checkInCountdown }}</strong>
              ({{ formatDateTime(match.scheduled_at) }}).
            </template>
            <template v-else>
              Match start time: {{ formatDateTime(match.scheduled_at) }}.
            </template>
            <template v-if="checkInDeadlineLabel">
              <strong data-testid="check-in-deadline">Check in by {{ checkInDeadlineLabel }}</strong>:
              a team that has not checked in by then forfeits as a no-show.
            </template>
            <template v-else>
              Teams that fail to check in can be forfeited as a no-show.
            </template>
          </v-alert>
          <v-alert
            v-else-if="checkInDeadlineLabel"
            type="info"
            variant="tonal"
            density="compact"
            class="mb-4"
          >
            <strong data-testid="check-in-deadline">Check in by {{ checkInDeadlineLabel }}</strong>:
            a team that has not checked in by then forfeits as a no-show.
          </v-alert>
          <!-- Per-participant check-in status -->
          <div class="d-flex align-center mb-2">
            <v-icon
              :color="match.participant1_checked_in_at ? 'success' : 'grey'"
              class="mr-2"
            >
              {{ match.participant1_checked_in_at ? 'mdi-check-circle' : 'mdi-circle-outline' }}
            </v-icon>
            <span>{{ match.participant1_name || 'TBD' }}</span>
            <span v-if="match.participant1_checked_in_at" class="text-caption ml-2 text-success">
              Checked in
            </span>
          </div>
          <div class="d-flex align-center mb-4">
            <v-icon
              :color="match.participant2_checked_in_at ? 'success' : 'grey'"
              class="mr-2"
            >
              {{ match.participant2_checked_in_at ? 'mdi-check-circle' : 'mdi-circle-outline' }}
            </v-icon>
            <span>{{ match.participant2_name || 'TBD' }}</span>
            <span v-if="match.participant2_checked_in_at" class="text-caption ml-2 text-success">
              Checked in
            </span>
          </div>

          <v-btn
            v-if="!userAlreadyCheckedIn"
            color="primary"
            size="large"
            :disabled="!userRegistrationId"
            :loading="tournamentsStore.matchCheckInState.loading"
            @click="handleMatchCheckIn"
          >
            <v-icon start>mdi-check</v-icon>
            Check In
          </v-btn>
          <v-alert v-else type="info" variant="tonal" density="compact">
            You've checked in. Waiting for opponent...
          </v-alert>

          <!-- Provisional lineup declaration (§0b) — declare who's playing. -->
          <LineupDeclarePanel
            :tournament-id="tournament.id"
            :match-id="match.id"
            :user-registration-id="userRegistrationId"
            :user-registration="myRegistration"
            class="mt-4"
          />
        </v-card-text>
      </v-card>

      <!-- Lobby Presence Bar (shown during live lobby states) -->
      <LobbyPresenceBar
        v-if="showVetoLobby && lobbyParticipants.length > 0"
        :participants="lobbyParticipants"
        :spectator-count="lobbySpectatorCount"
        :connected="lobbyConnected"
      />

      <!-- Veto Panel: the live pick/ban, then the maps and sides it settled -->
      <VetoPanel
        v-if="showVetoPanel"
        :match-id="match.id"
        :match-format="match.match_format"
        :user-registration-id="userRegistrationId"
        :participant1-registration-id="match.participant1_registration_id"
        :participant2-registration-id="match.participant2_registration_id"
        :participant1-name="match.participant1_name || 'Team 1'"
        :participant2-name="match.participant2_name || 'Team 2'"
      />

      <!-- Result Submission/Confirmation Panel -->
      <template v-if="showResultPanel">
        <!-- Show confirmation panel when opponent has submitted -->
        <ResultConfirmationPanel
          v-if="showConfirmationPanel && currentResult"
          :match-id="match.id"
          :claim="currentResult"
          :team-a-name="match.participant1_name || 'Team 1'"
          :team-b-name="match.participant2_name || 'Team 2'"
          :team-a-registration-id="match.participant1_registration_id || ''"
          :team-b-registration-id="match.participant2_registration_id || ''"
          :submitter-name="getSubmitterName(currentResult)"
          :tournament-id="tournament.id"
          :registration-id="userRegistrationId ?? undefined"
          class="mb-6"
          @confirmed="handleResultConfirmed"
          @disputed="handleResultDisputed"
        />

        <!-- Show submission panel when user can submit -->
        <ResultSubmissionPanel
          v-else-if="canSubmitResult"
          :match-id="match.id"
          :tournament-id="tournament.id"
          :team-a-name="match.participant1_name || 'Team 1'"
          :team-b-name="match.participant2_name || 'Team 2'"
          :team-a-registration-id="match.participant1_registration_id || ''"
          :team-b-registration-id="match.participant2_registration_id || ''"
          :match-format="matchFormat"
          :maps="vetoPickedMaps"
          :selectable-maps="selectableMaps"
          class="mb-6"
        />

        <!-- Disputed: the organiser decides; no score form for either side -->
        <v-alert
          v-else-if="match.disputed || match.status === 'disputed'"
          type="warning"
          variant="tonal"
          class="mb-6"
          data-testid="result-disputed-notice"
        >
          <div class="font-weight-medium">This result is under dispute.</div>
          <div class="text-body-2">
            An organiser will review it and decide; the outcome appears here. Add evidence or
            a message in the dispute thread below.
          </div>
        </v-alert>

        <!-- Show waiting message when user submitted and waiting for opponent -->
        <v-card v-else-if="showWaitingForOpponent && currentResult" class="mb-6">
          <v-card-title class="d-flex align-center">
            <v-icon start color="info">mdi-clock-outline</v-icon>
            Awaiting Opponent Confirmation
          </v-card-title>
          <v-card-text>
            <p class="mb-4">
              You have submitted a result. Waiting for your opponent to confirm or dispute.
            </p>

            <v-card variant="outlined" class="pa-3 mb-4">
              <div class="text-center">
                <strong>Submitted Result:</strong>
                <div class="text-h5 mt-2">
                  {{ match.participant1_name }} {{ currentResult.claimed_participant1_score }} -
                  {{ currentResult.claimed_participant2_score }} {{ match.participant2_name }}
                </div>
              </div>
            </v-card>

            <v-alert v-if="autoConfirmCountdown" type="info" variant="tonal">
              <v-icon start size="small">mdi-robot</v-icon>
              Auto-confirms in <strong>{{ autoConfirmCountdown }}</strong> if not disputed.
            </v-alert>
          </v-card-text>
        </v-card>
      </template>
      </div>

      <!-- Demos recorded for each map, for participants to download -->
      <MatchDemosCard
        :match-id="match.id"
        :match-status="match.status"
        :map-names="vetoPickedMaps.map((m) => m.name)"
        :logged-in="authStore.isAuthenticated"
        class="mb-4"
      />

      <!-- Who's playing, and the lobby chat, side by side -->
      <v-row v-if="showLineups || showChat" class="mb-2">
        <v-col v-if="showLineups" cols="12" :md="showChat ? 6 : 12">
          <!-- Lineups (who played) — provisional declaration + demo-derived,
               opponent-visible once locked. -->
          <LineupPanel
            :tournament-id="tournament.id"
            :match-id="match.id"
            :participant1-registration-id="match.participant1_registration_id"
            :participant2-registration-id="match.participant2_registration_id"
            :participant1-name="match.participant1_name"
            :participant2-name="match.participant2_name"
            :participant1-team-season-id="tournamentsStore.matchParticipants?.participant1?.team_season_id"
            :participant2-team-season-id="tournamentsStore.matchParticipants?.participant2?.team_season_id"
            :participant1-player-id="tournamentsStore.matchParticipants?.participant1?.player_id"
            :participant2-player-id="tournamentsStore.matchParticipants?.participant2?.player_id"
            :match-status="match.status"
            class="h-100"
          />
        </v-col>
        <v-col v-if="showChat" cols="12" :md="showLineups ? 6 : 12">
          <LobbyChatPanel
            :messages="lobbyChatMessages"
            :connected="lobbyConnected"
            :can-team-chat="lobbyUserRole === 'participant'"
            :error="lobbyChatError"
            class="h-100"
            @send="handleChatSend"
          />
        </v-col>
      </v-row>

      <!-- Substitutes: captains add players for this match, before or during it -->
      <MatchSubstitutesCard
        v-if="showSubstitutes"
        :match-id="match.id"
        :registration-id="userRegistrationId"
        :can-add="canSchedule || canManageSubstitutes"
        :admin="!canSchedule && canManageSubstitutes"
        :user-id="authStore.user?.id ?? null"
        :closed="matchClosed || (resultIsIn && !canManageSubstitutes)"
        :reason-required="resultIsIn && canManageSubstitutes"
      />

      <!-- Game server (MatchZy integration §7.2) -->
      <MatchServerPanel
        v-if="matchIdRef"
        :match-id="matchIdRef"
        :is-admin="authStore.isAdmin"
      />

      <!-- Result Review Alert (admin-flagged review) -->
      <ResultReviewAlert
        v-if="match.status === 'completed'"
        :match-id="match.id"
        :user-registration-id="userRegistrationId"
      />

      <!-- A completed result can still be disputed (no time limit); the
           admin queue reviews it. Captains, owners and delegates only. -->
      <CompletedResultDisputeCard
        v-if="canDisputeCompleted"
        :tournament-id="tournament.id"
        :match-id="match.id"
        :registration-id="userRegistrationId!"
        :claim-id="currentResult?.id ?? null"
        :server-reported="!!currentResult && (currentResult.source === 'server' || !currentResult.submitted_by_registration_id)"
        @disputed="handleCompletedDisputed"
      />

      <!-- Dispute Thread (when match is disputed and we have a dispute from result history) -->
      <DisputeThreadPanel
        v-if="match.disputed && activeDisputeId"
        :dispute-id="activeDisputeId"
        :can-reply="!!userRegistrationId"
      />

      <!-- Match Evidence -->
      <v-card v-if="evidenceStore.linkedDemos.length > 0 || evidenceStore.evidence.length > 0" class="mb-6">
        <v-card-title>
          <v-icon start>mdi-file-document-outline</v-icon>
          Match Evidence
        </v-card-title>
        <v-card-text>
          <EvidenceDisplay
            :linked-demos="evidenceStore.linkedDemos"
            :evidence="evidenceStore.evidence"
            :match-id="match.id"
          />
        </v-card-text>
      </v-card>

      <!-- Result History -->
      <ResultHistoryTimeline
        v-if="resultHistory.length > 0"
        :history="resultHistory"
        :team-a-name="match.participant1_name || 'Team 1'"
        :team-b-name="match.participant2_name || 'Team 2'"
        class="mb-6"
      />

      <!-- Proposal History -->
      <v-card v-if="proposalHistory.length > 0">
        <v-card-title>
          <v-icon start>mdi-history</v-icon>
          Scheduling History
        </v-card-title>
        <v-card-text>
          <v-timeline density="compact" side="end">
            <v-timeline-item
              v-for="proposal in proposalHistory"
              :key="proposal.id"
              :dot-color="getProposalStatusColor(proposal.status)"
              size="small"
            >
              <div class="d-flex justify-space-between align-center">
                <div>
                  <strong>{{ getProposalStatusLabel(proposal.status) }}</strong>
                  <div class="text-caption text-medium-emphasis">
                    {{ formatDateTime(proposal.created_at) }}
                  </div>
                </div>
                <v-chip size="x-small" :color="getProposalStatusColor(proposal.status)">
                  {{ proposal.proposed_times.length }} time{{ proposal.proposed_times.length > 1 ? 's' : '' }} proposed
                </v-chip>
              </div>
            </v-timeline-item>
          </v-timeline>
        </v-card-text>
      </v-card>
    </template>

    <!-- Not Found -->
    <EmptyState
      v-else-if="!loading"
      icon="mdi-alert-circle"
      title="Match Not Found"
      subtitle="The match you're looking for doesn't exist."
    >
      <template #action>
        <v-btn color="primary" class="mt-4" :to="{ name: 'tournaments' }">
          Browse Tournaments
        </v-btn>
      </template>
    </EmptyState>

    <!-- Confirm Dialog -->
    <ConfirmDialogHost :dialog="confirmDialog" />

  </v-container>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, ApiError } from '@/api'
import { getProposalStatusColor, getProposalStatusLabel } from '@/stores/matchScheduling'
import type { ResultClaimResponse } from '@/stores/matchResults'
import { useTournamentsStore } from '@/stores/tournaments'
import { useMatchDetail } from '@/composables/useMatchDetail'
import { useMatchLobby, provideMatchLobby } from '@/composables/useMatchLobby'
import MatchStatusTimeline from '@/components/match/MatchStatusTimeline.vue'
import MatchSchedulingPanel from '@/components/match/MatchSchedulingPanel.vue'
import ResultSubmissionPanel from '@/components/match/results/ResultSubmissionPanel.vue'
import ResultConfirmationPanel from '@/components/match/results/ResultConfirmationPanel.vue'
import ResultHistoryTimeline from '@/components/match/results/ResultHistoryTimeline.vue'
import MapResultsSummary from '@/components/match/results/MapResultsSummary.vue'
import EvidenceDisplay from '@/components/match/evidence/EvidenceDisplay.vue'
import VetoPanel from '@/components/match/veto/VetoPanel.vue'
import LineupPanel from '@/components/match/LineupPanel.vue'
import { formatClock } from '@/utils/vetoClock'
import MatchDemosCard from '@/components/match/MatchDemosCard.vue'
import LineupDeclarePanel from '@/components/match/LineupDeclarePanel.vue'
import LobbyChatPanel from '@/components/match/LobbyChatPanel.vue'
import MatchServerPanel from '@/components/match/MatchServerPanel.vue'
import MatchSubstitutesCard from '@/components/match/MatchSubstitutesCard.vue'
import { useAuthStore } from '@/stores/auth'
import { useMatchServerStore } from '@/stores/matchServer'
import LobbyPresenceBar from '@/components/match/LobbyPresenceBar.vue'
import DisputeThreadPanel from '@/components/match/DisputeThreadPanel.vue'
import CompletedResultDisputeCard from '@/components/match/results/CompletedResultDisputeCard.vue'
import ConfirmDialogHost from '@/components/ConfirmDialogHost.vue'
import ErrorAlert from '@/components/ErrorAlert.vue'
import EmptyState from '@/components/EmptyState.vue'
import { useDisputesStore } from '@/stores/disputes'
import ResultReviewAlert from '@/components/match/results/ResultReviewAlert.vue'
import { useSnackbar } from '@/composables/useSnackbar'
import { useActionFeedback } from '@/composables/useActionFeedback'
import { useConfirmDialog } from '@/composables/useConfirmDialog'
import { formatDateTime, formatWhen } from '@/utils/formatters'
import { seriesScore } from '@/utils/seriesScore'
import {
  noTimeLabel, waitingForTimeHeading, waitingForTimeNote, type MatchTimeContext,
} from '@/utils/matchSchedulingCopy'
import {
  getMatchStatusColor, getMatchStatusLabel, formatMatchFormat,
} from '@/utils/matchStatus'
import { canManageSubstitutes as canManageSubstitutesFor } from '@/utils/matchRescue'

const route = useRoute()

const {
  match, tournament, activeProposal, proposalHistory,
  currentResult, resultHistory, matchFormat, statusHistory,
  loading, schedulingLoading, error: combinedError, clearError,
  showSchedulingPanel, showCheckInPanel, isProposer, isOwnTeamProposal, canSchedule, canPropose,
  showResultPanel, showConfirmationPanel, canSubmitResult,
  showWaitingForOpponent, autoConfirmCountdown, checkInCountdown, vetoPickedMaps,
  selectableMaps,
  opponentPlayerId, suggestedTimes, userRegistrationId, canCheckIn, myRegistration,
  fetchAll,
  refreshMatch,
  schedulingStore,
  resultsStore,
  evidenceStore,
} = useMatchDetail()

const tournamentsStore = useTournamentsStore()
const disputesStore = useDisputesStore()

// UI state (stays in the page)
const snackbar = useSnackbar()
const feedback = useActionFeedback()
const confirmDialog = useConfirmDialog()

// Own the match-lobby composable at the page level and provide it to
// descendants (VetoPanel, chat/presence panels) so there's a single
// websocket per match regardless of consumer count. Previously VetoPanel
// instantiated the composable and re-exposed lobby state via defineExpose,
// which coupled MatchDetailPage to a template ref — moved to provide/inject.
const matchIdRef = computed<string | null>(() => match.value?.id ?? null)

// Game-server reservation state (MatchZy §7.2): fetched per match, kept
// fresh by status changes + the lobby websocket pushes.
const authStore = useAuthStore()
const matchServerStore = useMatchServerStore()
watch(
  matchIdRef,
  (id) => {
    matchServerStore.clear()
    if (id) {
      void matchServerStore.fetchMatchServer(id)
      void matchServerStore.fetchSubstitutions(id)
    }
  },
  { immediate: true },
)
watch(
  () => match.value?.status,
  (status, prev) => {
    if (status && prev && status !== prev && matchIdRef.value) {
      void matchServerStore.fetchMatchServer(matchIdRef.value)
    }
  },
)

// §7.3 / review M7: on a reload during server setup or a live match the
// veto panel never mounts (it only renders for checking_in/pick_ban), so
// nothing would open the lobby socket — connect it here whenever a
// reservation is active.
//
// `ensureConnected`, not `initialize`: this fires on EVERY reservation status
// change, and `initialize` clears the veto store and reconnects — so each
// server update used to blank the veto panel and open a window in which
// pushed frames were lost.
watch(
  () => matchServerStore.reservation?.status,
  (status, prev) => {
    if (status === prev) return
    if (matchServerStore.isActive()) matchLobby.ensureConnected()
    // A reservation that moved under the page (server ready, match live,
    // series over) usually means the match status moved too, and no socket
    // frame says so.
    if (prev !== undefined) void refreshMatch()
  },
)
const matchLobby = useMatchLobby(matchIdRef, userRegistrationId, canCheckIn)

/** In-progress series score, live from the lobby socket after each map. */
const liveSeriesScore = computed(() =>
  seriesScore(match.value ?? {}, matchServerStore.mapsWon),
)
// Every match read replaces the object; from then on its stored score (which
// the API wrote before pushing the tally, and which carries admin
// corrections) is the truth.
watch(match, () => matchServerStore.clearMapsWon())
provideMatchLobby(matchLobby)

// The veto panel mounts (and reads the then-pending session) when check-in
// opens. Nothing told it when the match later moved to pick_ban and the
// session started, so both captains sat on "Waiting" while the coin was
// flipped and the first turn timed out. React to the match status itself.
watch(
  () => match.value?.status,
  (status, prev) => {
    if (status === 'pick_ban' && prev !== undefined && prev !== 'pick_ban') {
      void matchLobby.resync({ rejoin: true })
    }
  },
)

const lobbyParticipants = matchLobby.participants
const lobbySpectatorCount = matchLobby.spectatorCount
const lobbyConnected = matchLobby.connected
const lobbyChatMessages = matchLobby.chatMessages
const lobbyChatError = matchLobby.chatError
const lobbyUserRole = matchLobby.userRole

function handleChatSend(chatType: 'team' | 'all', content: string) {
  matchLobby.sendChat(chatType, content)
}

// The live veto lobby (presence, chat) belongs to check-in and pick/ban:
// checking_in previews the upcoming veto, pick_ban runs it.
const showVetoLobby = computed(() => {
  if (!match.value || !tournament.value) return false
  if (!match.value.veto_required) return false
  return ['checking_in', 'pick_ban'].includes(match.value.status)
})

// The veto panel itself stays up after the veto: once a finished veto has
// started the match (no game server in play), it is the only place the
// teams can see which maps they play and on which sides.
const showVetoPanel = computed(() => {
  if (!match.value || !tournament.value) return false
  if (!match.value.veto_required) return false
  return [
    'checking_in', 'pick_ban', 'in_progress', 'awaiting_result', 'disputed', 'completed',
  ].includes(match.value.status)
})

// Forfeit: available when user is a participant and match is active
const canForfeit = computed(() => {
  if (!match.value || !userRegistrationId.value || !tournament.value) return false
  return ['scheduled', 'checking_in', 'ready', 'pick_ban', 'in_progress', 'awaiting_result'].includes(match.value.status)
})

// League › Season › Cup › Match, by name. A cup outside any league falls
// back to the global list.
const scope = ref<{ leagueName: string | null; seasonName: string | null }>({ leagueName: null, seasonName: null })
watch(
  () => [tournament.value?.league_id, tournament.value?.season_id] as const,
  async ([leagueId, seasonId]) => {
    if (!leagueId) { scope.value = { leagueName: null, seasonName: null }; return }
    const [league, season] = await Promise.all([
      api.GET('/v1/leagues/{league_id}', { params: { path: { league_id: leagueId } } }).catch(() => null),
      seasonId ? api.GET('/v1/league-seasons/{season_id}', { params: { path: { season_id: seasonId } } }).catch(() => null) : null,
    ])
    scope.value = { leagueName: league?.data?.data?.name ?? null, seasonName: season?.data?.data?.name ?? null }
  },
  { immediate: true },
)
const breadcrumbs = computed(() => {
  const items: Array<{ title: string; to?: object; disabled?: boolean }> = []
  const t = tournament.value
  if (t?.league_id) {
    items.push({ title: scope.value.leagueName ?? 'League', to: { name: 'league-detail', params: { id: t.league_id } } })
    if (t.season_id) {
      items.push({
        title: scope.value.seasonName ?? 'Season',
        to: { name: 'league-detail', params: { id: t.league_id }, query: { season: t.season_id, tab: 'tournaments' } },
      })
    }
  } else {
    items.push({ title: 'Tournaments', to: { name: 'tournaments' } })
  }
  items.push({ title: t?.name || 'Tournament', to: { name: 'tournament-detail', params: { slug: route.params.tournamentSlug } } })
  items.push({ title: `Round ${match.value?.round ?? ''} · Match ${match.value?.match_number ?? ''}`, disabled: true })
  return items
})

/** "Tonight 19:30 · Best of 3" — when, then what. */
const whenLine = computed(() => {
  if (!match.value) return ''
  const when = formatWhen(match.value.scheduled_at)
  const format = formatMatchFormat(match.value.match_format)
  return when ? `${when} · ${format}` : `${format} · ${noTimeLabel(timeContext.value.selfScheduled)}`
})

const timeContext = computed<MatchTimeContext>(() => ({
  status: match.value?.status ?? '',
  hasTime: !!match.value?.scheduled_at,
  selfScheduled: tournament.value?.scheduling_mode === 'self_scheduled',
  canAgreeTime: showSchedulingPanel.value && canSchedule.value,
}))

/**
 * The one thing this phase asks of the viewer. Null once the match is over
 * (the header carries the score) or when no panel would render.
 */
const nowHeading = computed(() => {
  const m = match.value
  if (!m) return null
  const mine = !!userRegistrationId.value
  switch (m.status) {
    case 'pending': return 'Waiting for both teams to be decided'
    case 'ready': return waitingForTimeHeading(timeContext.value)
    case 'scheduled': return m.scheduled_at ? `Match set for ${formatWhen(m.scheduled_at)}` : waitingForTimeHeading(timeContext.value)
    case 'checking_in':
      if (!mine) return 'Teams are checking in'
      if (userAlreadyCheckedIn.value) return 'Checked in — waiting for your opponent'
      return canCheckIn.value ? 'Check in for the match' : 'Your captain needs to check in'
    case 'pick_ban': {
      const left = matchLobby.timeRemaining.value
      const phase = matchLobby.phase.value
      return left !== null && (phase === 'banning' || phase === 'picking')
        ? `Pick and ban maps — ${formatClock(left)} left`
        : 'Pick and ban maps'
    }
    case 'in_progress':
      // A server-reported claim can be pending while the match still reads
      // in_progress; the ask is then to confirm, not to keep watching.
      if (showConfirmationPanel.value) return confirmHeading.value
      return canSubmitResult.value ? 'Report the result when the series ends' : 'The match is live'
    case 'awaiting_result':
      if (showConfirmationPanel.value) return confirmHeading.value
      if (canSubmitResult.value) return 'Report the result'
      return 'Waiting for the result'
    case 'disputed': return 'Result under dispute'
    default: return null
  }
})

/**
 * What the viewer is waiting on when the phase has no panel of its own —
 * a Now card with a heading and nothing under it read as broken.
 */
const nowNote = computed(() => {
  const m = match.value
  if (!m) return null
  switch (m.status) {
    case 'ready':
      return waitingForTimeNote(timeContext.value)
    case 'scheduled':
      return m.scheduled_at
        ? "Check-in opens here shortly before the start. A team that doesn't check in can be forfeited as a no-show."
        : waitingForTimeNote(timeContext.value)
    case 'checking_in': {
      // A rostered player who cannot check in used to get the heading "Check
      // in for the match" over an empty card: no button, and no word that it
      // is the captain's to do.
      if (!userRegistrationId.value || canCheckIn.value || userAlreadyCheckedIn.value) return null
      const by = checkInDeadlineLabel.value
      return (
        "Only your team's captain, the team owner or a delegate can check in. " +
        `If nobody checks in${by ? ` by ${by}` : ' before the deadline'}, your team forfeits as a no-show.`
      )
    }
    default:
      return null
  }
})

/**
 * When the open check-in window closes. Absent until the window opens, and on
 * a backend older than the field.
 */
const checkInDeadlineLabel = computed(() => {
  const deadline = match.value?.check_in_deadline
  return deadline ? formatDateTime(deadline) : null
})

const showLineups = computed(() =>
  !!match.value && !!(match.value.participant1_registration_id || match.value.participant2_registration_id),
)
const showChat = computed(() => showVetoLobby.value && lobbyConnected.value)

// Active dispute for this match (fetched via GET /tournaments/{id}/matches/{id}/dispute)
const activeDisputeId = computed(() => disputesStore.matchDispute?.id ?? null)

/**
 * A completed match may still be disputed by either side's captain, owner or
 * delegate, as long as no dispute is already open on it.
 */
const matchClosed = computed(() =>
  ['completed', 'cancelled', 'forfeit'].includes(match.value?.status ?? ''),
)

/**
 * The result is in (or disputed): the lineup is evidence now. Captains are
 * done; organisers may still correct it, with a reason.
 */
const resultIsIn = computed(() =>
  ['awaiting_result', 'disputed'].includes(match.value?.status ?? ''),
)

/**
 * Organisers who may add, approve and reject substitutes (site admins, or a
 * tournament admin/moderator scoped to this tournament), as the API decides.
 */
const canManageSubstitutes = computed(() =>
  canManageSubstitutesFor(authStore.isAdmin, authStore.roles, tournament.value?.id),
)

/**
 * The substitutes card: both sides known, and the viewer plays in the match
 * or organises it (the list is participant/admin-only on the API).
 */
const showSubstitutes = computed(
  () =>
    !!match.value?.participant1_registration_id &&
    !!match.value?.participant2_registration_id &&
    (!!userRegistrationId.value || canManageSubstitutes.value),
)

const canDisputeCompleted = computed(() =>
  !!match.value &&
  match.value.status === 'completed' &&
  !match.value.disputed &&
  !activeDisputeId.value &&
  !!userRegistrationId.value &&
  canSchedule.value,
)

async function handleCompletedDisputed() {
  snackbar.show('Dispute sent. An organiser will review it.', 'success')
  await fetchAll()
}

const userAlreadyCheckedIn = computed(() => {
  if (!match.value || !userRegistrationId.value) return false
  if (userRegistrationId.value === match.value.participant1_registration_id)
    return !!match.value.participant1_checked_in_at
  if (userRegistrationId.value === match.value.participant2_registration_id)
    return !!match.value.participant2_checked_in_at
  return false
})

// Template helpers
function isWinner(registrationId: string | null | undefined): boolean {
  if (!registrationId || !match.value?.winner_registration_id) return false
  return match.value.winner_registration_id === registrationId
}

// Match status/format helpers imported from @/utils/matchStatus.

function getSubmitterName(claim: ResultClaimResponse): string {
  // Server-reported claims have no submitting team; falling through used to
  // name participant 2 as the submitter.
  if (claim.source === 'server' || !claim.submitted_by_registration_id) return 'The game server'
  if (claim.submitted_by_registration_id === match.value?.participant1_registration_id) {
    return match.value?.participant1_name || 'Opponent'
  }
  return match.value?.participant2_name || 'Opponent'
}

/** Heading for a pending claim the viewer's team is asked to confirm. */
const confirmHeading = computed(() => {
  const claim = currentResult.value
  const fromServer = !!claim && (claim.source === 'server' || !claim.submitted_by_registration_id)
  return fromServer
    ? 'Confirm the result the game server reported'
    : 'Confirm the result your opponent reported'
})

// Match check-in
async function handleMatchCheckIn() {
  if (!tournament.value || !match.value || !userRegistrationId.value) return
  await feedback.run(
    () => tournamentsStore.matchCheckIn(tournament.value!.id, match.value!.id, userRegistrationId.value!),
    {
      success: 'Checked in successfully!',
      failureFallback: 'Failed to check in',
      errorSource: tournamentsStore,
      after: fetchAll,
    },
  )
}

// Forfeit handler — requires the forfeiting user's registration id so the
// backend knows which side conceded (endpoint body is { registration_id }).
function handleForfeit() {
  if (!tournament.value || !match.value || !userRegistrationId.value) return
  const regId = userRegistrationId.value
  confirmDialog.confirm({
    title: 'Forfeit Match',
    message: 'Are you sure you want to forfeit this match? This cannot be undone. Your opponent will be declared the winner.',
    action: 'Forfeit',
    color: 'error',
    handler: async () => {
      await tournamentsStore.forfeitMatch(tournament.value!.id, match.value!.id, regId)
      snackbar.show('Match forfeited.', 'warning')
      await fetchAll()
    },
  })
}

/**
 * Run one scheduling action. Every refusal re-reads the match and its
 * proposal: one pending proposal per match is enforced by the backend, so a
 * 409 means the other team (or a teammate) proposed or answered first, and
 * the page should show what actually happened rather than the stale card.
 * Other refusals (a clash, a time that has passed) keep the backend's detail.
 */
async function runSchedulingAction(
  action: () => Promise<unknown>,
  success: string,
  failureFallback: string,
) {
  try {
    await feedback.run(action, {
      success,
      failureFallback,
      errorSource: schedulingStore,
      after: fetchAll,
      rethrow: true,
    })
  } catch (e: unknown) {
    if (e instanceof ApiError && e.status === 409) {
      snackbar.show(
        'Someone answered or proposed first; this shows the latest proposal.',
        'warning',
      )
    }
    await fetchAll()
  }
}

// Thin event handlers
async function handlePropose(times: string[], notes?: string) {
  if (!tournament.value || !match.value) return
  await runSchedulingAction(
    () => schedulingStore.proposeSchedule(tournament.value!.id, match.value!.id, times, notes),
    'Schedule proposal sent!',
    'Failed to send proposal',
  )
}

async function handleAccept(selectedTime: string) {
  if (!tournament.value || !match.value || !activeProposal.value) return
  const proposalId = activeProposal.value.id
  await runSchedulingAction(
    () => schedulingStore.acceptProposal(tournament.value!.id, match.value!.id, {
      proposal_id: proposalId,
      selected_time: selectedTime,
    }),
    'Schedule accepted!',
    'Failed to accept proposal',
  )
}

async function handleReject(reason?: string) {
  if (!tournament.value || !match.value || !activeProposal.value) return
  const proposalId = activeProposal.value.id
  await runSchedulingAction(
    () => schedulingStore.rejectProposal(tournament.value!.id, match.value!.id, {
      proposal_id: proposalId,
    }, reason),
    'Proposal rejected',
    'Failed to reject proposal',
  )
}

async function handleCounter(times: string[], notes?: string) {
  if (!tournament.value || !match.value || !activeProposal.value) return
  const proposalId = activeProposal.value.id
  await runSchedulingAction(
    () => schedulingStore.counterPropose(tournament.value!.id, match.value!.id, proposalId, times, notes),
    'Counter-proposal sent!',
    'Failed to send counter-proposal',
  )
}

/**
 * Withdraw the viewer's team's pending proposal (P-9). Any captain, owner or
 * delegate of the proposing team may; the backend enforces that with a 403.
 */
async function handleWithdraw() {
  if (!tournament.value || !match.value || !activeProposal.value) return
  const proposalId = activeProposal.value.id
  await runSchedulingAction(
    () => schedulingStore.cancelProposal(tournament.value!.id, match.value!.id, {
      proposal_id: proposalId,
    }),
    'Proposal withdrawn',
    'Failed to withdraw proposal',
  )
}

/**
 * P-127 — the submitter's feedback, driven by state rather than by an event.
 *
 * This replaces `handleResultSubmitted`, which was bound to
 * `ResultSubmissionPanel`'s `@submitted` and **could never run**: the panel
 * renders behind `canSubmitResult`, `submitResult` writes the new pending
 * claim that falsifies it, and Vue's `emit()` discards events from an
 * unmounted instance. So the user got no confirmation that the most
 * important action on the page had worked. See the watcher in
 * `useMatchDetail` for the full mechanism and for the match refresh.
 *
 * Unlike `@disputed`/`@confirmed` below — which P-6 deliberately left wired
 * as the correct response should the event ever land — the `@submitted`
 * binding is GONE from the template rather than kept alongside this watcher,
 * because the two would double-fire the snackbar the day the panel stops
 * being unmounted by its own write. Nothing is lost: this watcher fires on
 * exactly the same successful submission, mounted or not.
 */
watch(
  () => resultsStore.submitResultState.loading,
  (isLoading, wasLoading) => {
    if (isLoading || !wasLoading) return
    if (resultsStore.submitResultState.error) return
    snackbar.show('Result submitted! Waiting for opponent confirmation.', 'success')
  },
)

async function handleResultConfirmed() {
  snackbar.show('Result confirmed! Match completed.', 'success')
  await fetchAll()
}

/**
 * P-6: this used to call `fetchResultData()`, which refetches the CLAIM and the
 * claim history and nothing else — while disputing also rewrites the MATCH
 * (`status` → `disputed`, `disputed` → true) and creates the dispute row that
 * gates the thread panel. `fetchAll` is what `handleResultConfirmed` already
 * does, for the same reason.
 *
 * DO NOT rely on this handler for the refresh, though: `ResultConfirmationPanel`
 * is unmounted by the store write that precedes its own `emit('disputed')`, so
 * `@disputed` does not reliably arrive here at all. The refresh that actually
 * runs is the claim-status watcher in `useMatchDetail`; see the comment there.
 * This stays because it is the correct response if the event does land, and
 * because the snackbar is this component's to show.
 */
async function handleResultDisputed() {
  snackbar.show('Result disputed. An admin will review.', 'warning')
  await fetchAll()
}

// Lifecycle
watch(
  () => [route.params.tournamentSlug, route.params.matchId],
  ([slug, matchId]) => {
    // Params empty out while navigating away — don't fire a spurious fetch.
    if (slug && matchId) fetchAll()
  }
)

onMounted(() => { fetchAll() })
</script>

<style scoped>
.now-card {
  border: 2px solid rgb(var(--v-theme-primary));
  border-radius: 8px;
  padding: 20px 24px 8px;
  background: rgba(var(--v-theme-primary), 0.04);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
}
.now-eyebrow {
  color: rgb(var(--v-theme-primary));
  letter-spacing: 0.1em;
}
</style>
