<template>
  <v-sheet
    rounded="lg"
    border
    class="veto-turn-banner pa-4 mb-4"
    :class="`veto-turn-banner--${tone}`"
    :color="tone === 'normal' ? undefined : toneColor(tone)"
    :variant="tone === 'normal' ? 'outlined' : 'tonal'"
    data-testid="veto-turn-banner"
  >
    <div class="d-flex align-center flex-wrap ga-4">
      <div class="flex-grow-1" style="min-width: 0">
        <div class="text-overline lh-1 mb-1">
          {{ isMyTurn ? 'Your turn' : 'On the clock' }}
        </div>
        <div class="text-h6 font-weight-bold text-truncate" data-testid="veto-turn-team">
          <template v-if="isMyTurn">Your turn to {{ actionVerb }}</template>
          <template v-else>{{ actingTeamName ?? 'A team' }} to {{ actionVerb }}</template>
        </div>
      </div>

      <div class="text-right">
        <div
          v-if="seconds > 0"
          class="veto-turn-clock font-weight-bold"
          :class="`text-${toneColor(tone)}`"
          data-testid="veto-turn-clock"
          :aria-label="`${formatClock(seconds)} left`"
        >
          {{ formatClock(seconds) }}
        </div>
        <div
          v-else
          class="text-h6 font-weight-bold text-error"
          data-testid="veto-times-up"
        >
          <v-icon start size="small">mdi-timer-off-outline</v-icon>
          Time's up — choosing automatically…
        </div>
        <div class="text-caption text-medium-emphasis">{{ turnLengthLabel(totalSeconds) }}</div>
      </div>
    </div>

    <v-progress-linear
      class="mt-3"
      :model-value="fraction * 100"
      :color="toneColor(tone)"
      height="10"
      rounded
      aria-hidden="true"
      data-testid="veto-turn-bar"
    />

    <!-- Read out at 60, 30 and 10 seconds only; a live region updated every
         second would talk over everything else on the page. -->
    <div class="d-sr-only" aria-live="polite" data-testid="veto-turn-announcer">{{ announcement }}</div>
  </v-sheet>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  clockFraction,
  clockTone,
  crossedThreshold,
  formatClock,
  toneColor,
  turnLengthLabel,
} from '@/utils/vetoClock'

const props = defineProps<{
  /** Seconds left on this turn (already corrected to the server clock). */
  timeRemaining: number
  /** The session's turn length, for the bar and the "per ban/pick" label. */
  totalSeconds?: number | null
  /** Name of the team on the clock; null when unknown. */
  actingTeamName: string | null
  /** 'ban' | 'pick' | … — what the acting team has to do. */
  actionVerb: string
  /** Whether the viewer can make this choice (captain/delegate of the acting team). */
  isMyTurn: boolean
}>()

const seconds = computed(() => Math.max(0, props.timeRemaining))
const tone = computed(() => clockTone(seconds.value))
const fraction = computed(() => clockFraction(seconds.value, props.totalSeconds))

const announcement = ref('')
watch(seconds, (now, before) => {
  const t = crossedThreshold(before ?? null, now)
  if (t === null) return
  const who = props.isMyTurn ? 'your team' : (props.actingTeamName ?? 'the team on the clock')
  announcement.value = `${t} seconds left for ${who} to ${props.actionVerb}.`
})
</script>

<style scoped>
.veto-turn-clock {
  font-size: 3rem;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.lh-1 {
  line-height: 1;
}
</style>
