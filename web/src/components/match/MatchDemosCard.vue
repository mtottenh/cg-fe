<template>
  <v-card v-if="visible" data-testid="match-demos-card">
    <v-card-title class="d-flex align-center text-subtitle-1">
      <v-icon start>mdi-movie-open-outline</v-icon>
      Demos
    </v-card-title>
    <v-card-text>
      <p v-if="!loggedIn" class="text-body-2 text-medium-emphasis mb-0" data-testid="demos-login">
        Log in to download demos.
      </p>
      <v-list v-else density="compact" class="py-0">
        <v-list-item
          v-for="row in rows"
          :key="row.demoId + ':' + (row.gameNumber ?? 'x')"
          class="px-0"
          data-testid="demo-row"
        >
          <v-list-item-title class="text-body-2">
            {{ row.label }}
            <v-chip
              v-if="row.processing"
              size="x-small"
              variant="tonal"
              class="ml-2"
              data-testid="demo-processing"
            >
              Demo processing…
            </v-chip>
          </v-list-item-title>
          <v-list-item-subtitle v-if="row.sizeLabel">{{ row.sizeLabel }}</v-list-item-subtitle>
          <template #append>
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="mdi-download"
              :loading="downloading === row.demoId"
              :disabled="downloading !== null && downloading !== row.demoId"
              :aria-label="`Download the demo for ${row.label}`"
              data-testid="demo-download"
              @click="download(row.demoId)"
            >
              Download
            </v-btn>
          </template>
        </v-list-item>
      </v-list>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ApiError } from '@/api'
import { useMatchDemosStore, type MatchDemo } from '@/stores/matchDemos'
import { useSnackbar } from '@/composables/useSnackbar'
import { formatMapName } from '@/utils/maps'

const props = defineProps<{
  matchId: string
  matchStatus: string
  /** Map names in game order (from the veto), when known. */
  mapNames?: string[]
  loggedIn: boolean
}>()

/** Statuses in which demos can exist: the series has started. */
const STARTED = ['in_progress', 'awaiting_result', 'completed', 'disputed']

const store = useMatchDemosStore()
const snackbar = useSnackbar()
const downloading = ref<string | null>(null)

const started = computed(() => STARTED.includes(props.matchStatus))
const myDemos = computed(() => (store.matchId === props.matchId ? store.demos : []))

const visible = computed(() => started.value && (!props.loggedIn || myDemos.value.length > 0))

/** `2026-11-26_20-25-32_2_de_inferno_A_vs_B.dem` → `de_inferno`. */
function mapFromFileName(fileName: string): string | null {
  return /_((?:de|cs|ar|dz)_[a-z0-9]+)_/i.exec(fileName)?.[1] ?? null
}

function mapLabel(d: MatchDemo): string | null {
  const game = d.link.game_number
  const fromVeto = game != null ? props.mapNames?.[game - 1] : undefined
  if (fromVeto) return fromVeto
  const id = d.demo.metadata?.map_name || mapFromFileName(d.demo.file_name)
  return id ? formatMapName(id) : null
}

const rows = computed(() =>
  [...myDemos.value]
    .sort((a, b) => (a.link.game_number ?? 99) - (b.link.game_number ?? 99))
    .map((d) => {
      const game = d.link.game_number
      const map = mapLabel(d)
      const prefix = game != null ? `Map ${game}` : 'Demo'
      const bytes = d.demo.file_size_bytes
      return {
        demoId: d.demo.id,
        gameNumber: game ?? null,
        label: map ? `${prefix} · ${map}` : prefix,
        sizeLabel: bytes ? `${Math.max(1, Math.round(bytes / 1_048_576))} MB` : null,
        processing: d.demo.status === 'pending' || d.demo.status === 'processing',
      }
    }),
)

/** Start a download from a link fetched now (links expire after minutes). */
async function download(demoId: string): Promise<void> {
  downloading.value = demoId
  try {
    const link = await store.fetchDemoDownload(demoId)
    const a = document.createElement('a')
    a.href = link.download_url
    a.download = link.file_name
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
  } catch (e) {
    const detail = e instanceof ApiError && e.detail ? e.detail : 'Could not get the demo download link'
    snackbar.show(detail, 'error')
  } finally {
    downloading.value = null
  }
}

function load(): void {
  if (!started.value || !props.loggedIn) return
  store.fetchMatchDemos(props.matchId).catch(() => {})
}

onMounted(load)
// A demo is uploaded after each map; the last one can land just after the
// match completes, so a status change is worth a re-read.
watch(() => [props.matchId, props.matchStatus, props.loggedIn], load)
</script>
