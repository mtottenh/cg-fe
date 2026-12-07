<template>
  <v-dialog v-model="open" max-width="600" persistent>
    <v-card data-testid="substitution-modal">
      <v-card-title class="d-flex justify-space-between align-center">
        <span>{{ admin ? 'Add player to match' : 'Add a substitute' }}</span>
        <v-btn aria-label="Close" icon variant="text" @click="close">
          <v-icon>mdi-close</v-icon>
        </v-btn>
      </v-card-title>

      <v-divider />

      <v-card-text>
        <v-select
          v-if="chooseSide"
          v-model="side"
          aria-label="Team"
          label="Team"
          :items="sideItems"
          item-title="title"
          item-value="value"
          variant="outlined"
          density="comfortable"
          class="mb-2"
          data-testid="substitution-side"
        />

        <v-btn-toggle
          v-model="mode"
          mandatory
          density="comfortable"
          color="primary"
          class="mb-3"
          data-testid="substitution-mode"
        >
          <v-btn value="add" data-testid="mode-add">Add a player</v-btn>
          <v-btn value="swap" data-testid="mode-swap">Swap</v-btn>
          <v-btn value="short" data-testid="mode-short">Play short-handed</v-btn>
        </v-btn-toggle>

        <p class="text-body-2 mb-4" data-testid="substitution-explainer">{{ explainer }}</p>

        <v-select
          v-if="mode !== 'add'"
          v-model="playerOut"
          aria-label="Player leaving"
          label="Player leaving"
          :items="activeItems"
          item-title="title"
          item-value="value"
          variant="outlined"
          density="comfortable"
          class="mb-2"
          data-testid="substitution-out"
        />

        <v-autocomplete
          v-if="mode !== 'short'"
          v-model="playerIn"
          v-model:search="search"
          aria-label="Player joining"
          label="Player joining"
          placeholder="Type at least 2 letters of their name"
          :items="candidateItems"
          item-title="title"
          item-value="value"
          :loading="searching"
          no-filter
          variant="outlined"
          density="comfortable"
          hint="Any registered player with a linked Steam ID who does not play for the other team"
          persistent-hint
          class="mb-2"
          data-testid="substitution-in"
        >
          <template #item="{ props: itemProps, item }">
            <v-list-item v-bind="itemProps" :subtitle="item.raw.subtitle" />
          </template>
        </v-autocomplete>

        <v-text-field
          v-if="admin || reasonRequired"
          v-model="reason"
          :label="
            reasonRequired
              ? 'Reason (required: the result is in)'
              : 'Reason (kept in the audit trail)'
          "
          variant="outlined"
          density="comfortable"
          class="mt-2"
          data-testid="substitution-reason"
        />
        <template v-if="admin">
          <v-checkbox
            v-model="overrideRules"
            label="Override the opposing-roster and elo-cap rules"
            density="compact"
            hide-details
            data-testid="substitution-override"
          />
        </template>
      </v-card-text>

      <v-alert
        v-if="error"
        type="error"
        class="mx-4 mb-2"
        closable
        data-testid="substitution-error"
        @click:close="error = null"
      >
        {{ error }}
      </v-alert>

      <v-divider />

      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="close">Cancel</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :loading="store.substitutionState.loading"
          :disabled="!canSubmit"
          data-testid="substitution-submit"
          @click="confirmSubmit"
        >
          {{ submitLabel }}
        </v-btn>
      </v-card-actions>
      <ConfirmDialogHost :dialog="confirmDialog" />
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ApiError, api } from '@/api'
import type { components } from '@/api/types'
import { unwrapApi } from '@/stores/helpers'
import {
  useMatchServerStore,
  type Substitution,
  type SubstitutionCandidate,
} from '@/stores/matchServer'
import ConfirmDialogHost from '@/components/ConfirmDialogHost.vue'
import { useConfirmDialog } from '@/composables/useConfirmDialog'

type OptionsSide = components['schemas']['SubstitutionOptionsSide']
type Mode = 'add' | 'swap' | 'short'

const props = defineProps<{
  matchId: string
  /** The side being changed; omitted for an admin, who picks it. */
  registrationId?: string | null
  /** Admin mode: pick the side, give a reason, optionally override rules. */
  admin?: boolean
  /**
   * The API will refuse the change without a reason: an organiser changing
   * the lineup once the result is in, even from their own side's dialog.
   */
  reasonRequired?: boolean
}>()

const emit = defineEmits<{
  requested: [substitution: Substitution]
}>()

const open = defineModel<boolean>({ required: true })

const store = useMatchServerStore()
const confirmDialog = useConfirmDialog()

const sides = ref<OptionsSide[]>([])
const side = ref<string | null>(null)
const mode = ref<Mode>('add')
const playerOut = ref<string | null>(null)
const playerIn = ref<string | null>(null)
const search = ref('')
const candidates = ref<SubstitutionCandidate[]>([])
const searching = ref(false)
const reason = ref('')
const overrideRules = ref(false)
const error = ref<string | null>(null)

const chooseSide = computed(() => !!props.admin && !props.registrationId)

const sideItems = computed(() =>
  sides.value.map((s) => ({ title: s.participant_name, value: s.registration_id })),
)

const currentSide = computed(() => sides.value.find((s) => s.registration_id === side.value))

const activeItems = computed(() =>
  (currentSide.value?.active ?? []).map((p) => ({ title: p.display_name, value: p.player_id })),
)

const candidateItems = computed(() =>
  candidates.value.map((c) => ({
    title: c.display_name,
    value: c.player_id,
    subtitle: c.blocked ?? (c.rostered ? 'On the team roster' : 'Substitute'),
    props: { disabled: !!c.blocked && !(props.admin && overrideRules.value) },
  })),
)

const explainer = computed(() => {
  if (mode.value === 'add') {
    return (
      'The player joins this team for this match only: nobody is removed and the season ' +
      'roster does not change. Before the match they are in the server config from the ' +
      'start; during it they can connect straight away with the same details.'
    )
  }
  if (mode.value === 'swap') {
    return (
      'The new player is added straight away. The player leaving is removed from the ' +
      'server at the end of the current round (at once during warmup), so nobody is ' +
      'kicked mid-round.'
    )
  }
  return (
    'The player is removed at the end of the current round (at once during warmup) and ' +
    'the team needs one fewer player to ready up.'
  )
})

const submitLabel = computed(() =>
  mode.value === 'add' ? 'Add player' : mode.value === 'swap' ? 'Swap players' : 'Remove player',
)

const canSubmit = computed(() => {
  if (!side.value) return false
  if (props.reasonRequired && !reason.value.trim()) return false
  if (mode.value === 'add') return !!playerIn.value
  if (mode.value === 'swap') return !!playerIn.value && !!playerOut.value
  return !!playerOut.value
})

function reset() {
  error.value = null
  mode.value = 'add'
  playerOut.value = null
  playerIn.value = null
  search.value = ''
  candidates.value = []
  reason.value = ''
  overrideRules.value = false
  side.value = props.registrationId ?? null
}

watch(
  open,
  async (isOpen) => {
    if (!isOpen) return
    reset()
    try {
      const result = await unwrapApi(
        api.GET('/v1/matches/{match_id}/substitutions/options', {
          params: { path: { match_id: props.matchId } },
        }),
      )
      sides.value = result.data
    } catch (e) {
      error.value = e instanceof ApiError ? e.detail : 'Failed to load the teams'
    }
  },
  { immediate: true },
)

watch(side, () => {
  playerOut.value = null
  playerIn.value = null
  candidates.value = []
})

let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchSeq = 0
watch(search, (q) => {
  if (searchTimer) clearTimeout(searchTimer)
  const text = (q ?? '').trim()
  // Picking an item puts its name in the search box: don't search again.
  const picked = candidates.value.find((c) => c.player_id === playerIn.value)
  if (text.length < 2 || !side.value || picked?.display_name === text) return
  searchTimer = setTimeout(() => void runSearch(text), 250)
})

async function runSearch(q: string) {
  if (!side.value) return
  const seq = ++searchSeq
  searching.value = true
  try {
    const found = await store.searchSubstitutionCandidates(props.matchId, side.value, q)
    if (seq === searchSeq) candidates.value = found
  } catch (e) {
    if (seq === searchSeq) error.value = e instanceof ApiError ? e.detail : 'Search failed'
  } finally {
    if (seq === searchSeq) searching.value = false
  }
}

function close() {
  open.value = false
}

function nameOf(list: { title: string; value: string }[], id: string | null): string {
  return list.find((i) => i.value === id)?.title ?? 'this player'
}

function confirmSubmit() {
  if (mode.value === 'add') {
    void submit()
    return
  }
  const outName = nameOf(activeItems.value, playerOut.value)
  confirmDialog.confirm({
    title: mode.value === 'swap' ? 'Swap players?' : 'Play short-handed?',
    message:
      mode.value === 'swap'
        ? `${nameOf(candidateItems.value, playerIn.value)} is added now; ${outName} is removed at the end of the round.`
        : `${outName} is removed at the end of the round and the team plays one short.`,
    action: mode.value === 'swap' ? 'Swap' : 'Remove',
    color: 'warning',
    handler: submit,
  })
}

async function submit() {
  if (!side.value) return
  error.value = null
  try {
    const substitution = await store.createSubstitution(props.matchId, {
      kind: mode.value,
      registration_id: side.value,
      player_in_id: mode.value === 'short' ? null : playerIn.value,
      player_out_id: mode.value === 'add' ? null : playerOut.value,
      reason:
        (props.admin || props.reasonRequired) && reason.value.trim() ? reason.value.trim() : null,
      override_rules: !!props.admin && overrideRules.value,
    })
    emit('requested', substitution)
    open.value = false
  } catch (e) {
    error.value = e instanceof ApiError ? e.detail : 'Failed to add the substitute'
  }
}

defineExpose({ runSearch })
</script>
