<template>
  <v-card variant="outlined" class="mt-4" data-testid="veto-settings-card">
    <v-card-title class="text-subtitle-1">
      <v-icon class="mr-2">mdi-timer-outline</v-icon>
      Map veto
    </v-card-title>
    <v-card-text>
      <v-text-field
        v-model="secondsInput"
        type="number"
        :min="MIN_TURN_SECONDS"
        :max="MAX_TURN_SECONDS"
        label="Time per ban/pick (seconds)"
        aria-label="Time per ban or pick in seconds"
        :placeholder="String(DEFAULT_TURN_SECONDS)"
        persistent-placeholder
        :hint="`${MIN_TURN_SECONDS}–${MAX_TURN_SECONDS} seconds. Blank = ${DEFAULT_TURN_SECONDS} (5 minutes). Applies to vetoes that start after saving.`"
        persistent-hint
        variant="outlined"
        density="compact"
        class="mb-3"
        :error-messages="error"
        data-testid="veto-turn-seconds"
      />
      <v-btn
        color="primary"
        :disabled="!dirty || !!error.length"
        :loading="saving"
        data-testid="veto-settings-save"
        @click="save"
      >
        Save
      </v-btn>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useActionFeedback } from '@/composables/useActionFeedback'
import { useTournamentsStore, type TournamentResponse } from '@/stores/tournaments'
import {
  DEFAULT_TURN_SECONDS, MAX_TURN_SECONDS, MIN_TURN_SECONDS,
  mergeVetoTurnSeconds, parseTurnSeconds, readVetoTurnSeconds,
} from '@/utils/vetoClock'

const props = defineProps<{
  tournament: TournamentResponse
}>()

const tournamentsStore = useTournamentsStore()
const feedback = useActionFeedback()

const secondsInput = ref('')
const saving = ref(false)

const stored = computed(() => readVetoTurnSeconds(props.tournament.settings))
watch(
  () => [props.tournament.id, props.tournament.settings],
  () => { secondsInput.value = stored.value?.toString() ?? '' },
  { immediate: true, deep: true },
)

const parsed = computed(() => parseTurnSeconds(secondsInput.value))
const error = computed(() =>
  parsed.value === 'invalid'
    ? [`Enter a whole number of seconds from ${MIN_TURN_SECONDS} to ${MAX_TURN_SECONDS}, or leave blank`]
    : [],
)
const dirty = computed(() => parsed.value !== 'invalid' && parsed.value !== stored.value)

async function save() {
  if (!dirty.value || parsed.value === 'invalid') return
  const seconds = parsed.value
  saving.value = true
  try {
    // Settings only, so the save is accepted on a tournament that has started.
    await feedback.run(
      () => tournamentsStore.updateTournament(props.tournament.id, {
        settings: mergeVetoTurnSeconds(props.tournament.settings, seconds),
      }),
      {
        success: 'Veto settings saved',
        failureFallback: 'Failed to save the veto settings',
        errorSource: tournamentsStore.updateTournamentState,
      },
    )
  } finally {
    saving.value = false
  }
}
</script>
