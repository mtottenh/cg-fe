<template>
  <div>
    <div class="d-flex justify-space-between align-center mb-6">
      <h1 class="text-h4">Game Servers</h1>
      <v-btn color="primary" prepend-icon="mdi-plus" @click="openCreateModal">
        Register Server
      </v-btn>
    </div>

    <ErrorAlert :error="error" retryable @clear="error = null" @retry="refresh" />

    <v-card>
      <v-card-title class="d-flex align-center">
        <v-text-field
          v-model="search"
          aria-label="Search servers"
          prepend-inner-icon="mdi-magnify"
          label="Search servers"
          single-line
          hide-details
          density="compact"
          variant="outlined"
          style="max-width: 300px"
        />
        <v-spacer />
        <v-btn
          color="primary"
          variant="tonal"
          prepend-icon="mdi-refresh"
          :loading="loading"
          @click="refresh"
        >
          Refresh
        </v-btn>
      </v-card-title>

      <div class="table-scroll">
        <v-data-table
          :headers="headers"
          :items="filteredServers"
          :loading="loading"
          :items-per-page="10"
          class="elevation-0"
        >
          <template #[`item.name`]="{ item }">
            <div class="d-flex align-center ga-2">
              <span>{{ item.name }}</span>
              <v-chip v-if="!item.enabled" size="x-small" color="grey" variant="tonal">
                Disabled
              </v-chip>
              <v-chip
                v-if="updateAvailable(item)"
                size="x-small"
                color="info"
                variant="tonal"
                prepend-icon="mdi-arrow-up-bold"
                title="An update is available"
                data-testid="server-update-available"
                @click="openUpdatesModal(item)"
              >
                Update
              </v-chip>
              <v-chip
                v-if="demoUploadUnwired(item)"
                size="x-small"
                color="error"
                variant="tonal"
                prepend-icon="mdi-alert"
                title="MatchZy's demo upload block is missing: demos will not reach the portal"
                data-testid="server-demo-unwired"
              >
                Demo upload not wired
                <v-btn
                  aria-label="Repair the MatchZy config"
                  title="Repair the MatchZy config"
                  size="x-small"
                  variant="text"
                  class="ml-1"
                  :disabled="!canRepair(item)"
                  data-testid="server-demo-repair"
                  @click.stop="openUpdatesModal(item, 'repair')"
                >
                  Repair
                </v-btn>
              </v-chip>
            </div>
          </template>

          <template #[`item.address`]="{ item }">
            <code>{{ item.ip_address }}:{{ item.port }}</code>
          </template>

          <template #[`item.status`]="{ item }">
            <div class="d-flex align-center ga-1 flex-wrap py-1">
              <v-chip
                :color="getStatusColor(serverStatusMap, item.status)"
                :prepend-icon="getStatusIcon(serverStatusMap, item.status)"
                size="small"
                variant="tonal"
              >
                {{ getStatusLabel(serverStatusMap, item.status) }}
              </v-chip>
              <PasswordCheckBadge :check="item.password_check" size="x-small" />
            </div>
          </template>

          <template #[`item.agent`]="{ item }">
            <div class="d-flex align-center ga-1">
              <v-icon
                :icon="item.agent_connected ? 'mdi-lan-connect' : 'mdi-lan-disconnect'"
                :color="item.agent_connected ? 'success' : 'grey'"
                size="small"
              />
              <span class="text-caption">{{ heartbeatAge(item) }}</span>
            </div>
          </template>

          <template #[`item.gamestate`]="{ item }">
            <span class="text-caption">{{ item.last_gamestate ?? '—' }}</span>
          </template>

          <template #[`item.map`]="{ item }">
            <span
              class="text-caption"
              :title="item.last_status_at ? `From status at ${new Date(item.last_status_at).toLocaleString()}` : 'This agent does not report status'"
              data-testid="server-map"
            >
              {{ item.last_map ?? '—' }}
            </span>
          </template>

          <template #[`item.players`]="{ item }">
            <span class="text-caption" data-testid="server-players">
              {{ item.last_player_count ?? '—' }}
            </span>
          </template>

          <template #[`item.allow_pugs`]="{ item }">
            <v-switch
              :model-value="item.allow_pugs"
              color="primary"
              density="compact"
              hide-details
              :aria-label="`Allow pick-up games on ${item.name}`"
              :title="item.allow_pugs
                ? 'Pick-up games can use this server. Turn off on match nights so a PUG cannot hold it.'
                : 'Pick-up games cannot use this server; tournament matches only.'"
              :loading="pugToggleId === item.id"
              :disabled="pugToggleId !== null"
              :data-testid="`server-allow-pugs-${item.id}`"
              @update:model-value="toggleAllowPugs(item, $event === true)"
            />
          </template>

          <template #[`item.cert`]="{ item }">
            <span v-if="!item.agent_cert_expires_at" class="text-caption text-grey">
              not enrolled
            </span>
            <v-chip
              v-else
              size="x-small"
              variant="tonal"
              :color="certExpiringSoon(item) ? 'warning' : 'default'"
            >
              {{ certExpiry(item) }}
            </v-chip>
          </template>

          <template #[`item.actions`]="{ item }">
            <div class="d-flex align-center justify-end ga-1 flex-nowrap">
              <v-btn
                aria-label="Open console"
                title="Open console"
                size="small"
                variant="text"
                prepend-icon="mdi-console"
                data-testid="server-console-open"
                @click="openConsoleModal(item)"
              >
                Console
              </v-btn>
              <v-btn
                aria-label="Updates"
                title="Updates"
                size="small"
                variant="text"
                prepend-icon="mdi-update"
                data-testid="server-updates-open"
                @click="openUpdatesModal(item)"
              >
                Updates
              </v-btn>
              <v-btn
                aria-label="Edit server"
                title="Edit server"
                size="small"
                variant="text"
                prepend-icon="mdi-pencil"
                data-testid="server-edit"
                @click="openEditModal(item)"
              >
                Edit
              </v-btn>
              <v-btn
                aria-label="Enrollment token"
                title="Enrollment token"
                size="small"
                variant="text"
                prepend-icon="mdi-key"
                data-testid="server-enroll"
                @click="openEnrollModal(item)"
              >
                Enroll
              </v-btn>
              <v-btn
                aria-label="Bookings"
                title="Bookings"
                size="small"
                variant="text"
                prepend-icon="mdi-calendar-lock"
                data-testid="server-bookings"
                @click="openBookingsModal(item)"
              >
                Bookings
              </v-btn>
              <v-menu location="bottom end">
                <template #activator="{ props: menuProps }">
                  <v-btn
                    v-bind="menuProps"
                    aria-label="More actions"
                    icon
                    size="small"
                    variant="text"
                    data-testid="server-more"
                  >
                    <v-icon>mdi-dots-vertical</v-icon>
                  </v-btn>
                </template>
                <v-list density="compact">
                  <v-list-item
                    prepend-icon="mdi-key-remove"
                    title="Revoke agent certificates"
                    subtitle="Disconnects the agent until it re-enrolls"
                    :disabled="!item.agent_cert_expires_at"
                    data-testid="server-revoke"
                    @click="confirmRevoke(item)"
                  />
                  <v-list-item
                    prepend-icon="mdi-delete"
                    title="Delete server"
                    subtitle="Refused while a match is on it"
                    base-color="error"
                    data-testid="server-delete"
                    @click="confirmDelete(item)"
                  />
                </v-list>
              </v-menu>
            </div>
          </template>

          <template #no-data>
            <EmptyState
              icon="mdi-server-network"
              title="No game servers registered"
              subtitle="Register a server, then enroll its agent to bring it online."
            />
          </template>
        </v-data-table>
      </div>
    </v-card>

    <GameServerEditModal v-model="editModalOpen" :server="selectedServer" @saved="onSaved" />
    <GameServerEnrollModal v-model="enrollModalOpen" :server="selectedServer" />
    <GameServerBookingsModal v-model="bookingsModalOpen" :server="selectedServer" />
    <ServerConsoleModal v-model="consoleModalOpen" :server="selectedServer" @changed="refresh" />
    <ServerUpdatesModal v-model="updatesModalOpen" :server="selectedServer" :action="updatesAction" />
    <ConfirmDialogHost :dialog="confirmDialog" />
    <AppSnackbar v-model="snackbar.open" :text="snackbar.text" :color="snackbar.color" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import AppSnackbar from '@/components/AppSnackbar.vue'
import ConfirmDialogHost from '@/components/ConfirmDialogHost.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorAlert from '@/components/ErrorAlert.vue'
import GameServerEditModal from '@/components/admin/GameServerEditModal.vue'
import GameServerEnrollModal from '@/components/admin/GameServerEnrollModal.vue'
import GameServerBookingsModal from '@/components/admin/GameServerBookingsModal.vue'
import PasswordCheckBadge from '@/components/admin/PasswordCheckBadge.vue'
import ServerConsoleModal from '@/components/admin/ServerConsoleModal.vue'
import ServerUpdatesModal from '@/components/admin/ServerUpdatesModal.vue'
import { useConfirmDialog } from '@/composables/useConfirmDialog'
import { useGameServersStore } from '@/stores/gameServers'
import { useGameServerUpdatesStore } from '@/stores/gameServerUpdates'
import { anyUpdateAvailable } from '@/utils/gameServerUpdates'
import type { GameServer } from '@/stores/gameServers'
import { getStatusColor, getStatusIcon, getStatusLabel, serverStatusMap } from '@/utils/statusMaps'

const store = useGameServersStore()
const { servers, loading, error } = storeToRefs(store)
const updatesStore = useGameServerUpdatesStore()
const { overviews } = storeToRefs(updatesStore)
const confirmDialog = useConfirmDialog()

const search = ref('')
const editModalOpen = ref(false)
const enrollModalOpen = ref(false)
const bookingsModalOpen = ref(false)
const consoleModalOpen = ref(false)
const updatesModalOpen = ref(false)
const updatesAction = ref<'repair' | null>(null)
const selectedServer = ref<GameServer | null>(null)
const snackbar = ref({ open: false, text: '', color: 'success' })
const pugToggleId = ref<string | null>(null)

const headers = [
  { title: 'Name', key: 'name' },
  { title: 'Address', key: 'address', sortable: false },
  { title: 'Region', key: 'region' },
  { title: 'Status', key: 'status' },
  { title: 'Agent', key: 'agent', sortable: false },
  { title: 'Gamestate', key: 'gamestate', sortable: false },
  { title: 'Map', key: 'map', sortable: false },
  { title: 'Players', key: 'players', sortable: false, align: 'end' as const },
  { title: 'Pick-up games', key: 'allow_pugs', sortable: false },
  { title: 'Certificate', key: 'cert', sortable: false },
  { title: 'Actions', key: 'actions', sortable: false, align: 'center' as const },
]

const filteredServers = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return servers.value
  return servers.value.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.region.toLowerCase().includes(q) ||
      s.ip_address.includes(q),
  )
})

function heartbeatAge(server: GameServer): string {
  if (!server.last_heartbeat_at) return 'never'
  const seconds = Math.floor((Date.now() - new Date(server.last_heartbeat_at).getTime()) / 1000)
  if (seconds < 90) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  return `${Math.floor(seconds / 3600)}h ago`
}

function certExpiry(server: GameServer): string {
  if (!server.agent_cert_expires_at) return ''
  const days = Math.floor(
    (new Date(server.agent_cert_expires_at).getTime() - Date.now()) / 86_400_000,
  )
  return days < 0 ? 'expired' : `${days}d left`
}

function certExpiringSoon(server: GameServer): boolean {
  if (!server.agent_cert_expires_at) return false
  return new Date(server.agent_cert_expires_at).getTime() - Date.now() < 30 * 86_400_000
}

/**
 * The list endpoint carries no update state, so the badges come from each
 * server's GET /updates. A community runs a handful of servers, so they are
 * fetched after the list (four at a time, failures ignored); only servers
 * that ever had an agent are asked — the rest cannot support updates.
 */
async function refresh() {
  try {
    const list = await store.fetchServers()
    void updatesStore.fetchUpdatesQuietly(list.filter((s) => s.agent_version).map((s) => s.id))
  } catch {
    // The store's error is shown by ErrorAlert.
  }
}

function updateAvailable(server: GameServer): boolean {
  const o = overviews.value[server.id]
  return Boolean(o?.supported && anyUpdateAvailable(o))
}

function demoUploadUnwired(server: GameServer): boolean {
  const o = overviews.value[server.id]
  return Boolean(o?.supported && o.demo_upload_wired === false)
}

/** The modal's own rule: no repair while the agent is away or a job runs. */
function canRepair(server: GameServer): boolean {
  const o = overviews.value[server.id]
  return Boolean(o?.supported && o.agent_connected && !o.active_job)
}

function openUpdatesModal(server: GameServer, action: 'repair' | null = null) {
  selectedServer.value = server
  updatesAction.value = action
  updatesModalOpen.value = true
}

function openCreateModal() {
  selectedServer.value = null
  editModalOpen.value = true
}

function openEditModal(server: GameServer) {
  selectedServer.value = server
  editModalOpen.value = true
}

function openEnrollModal(server: GameServer) {
  selectedServer.value = server
  enrollModalOpen.value = true
}

function openBookingsModal(server: GameServer) {
  selectedServer.value = server
  bookingsModalOpen.value = true
}

function openConsoleModal(server: GameServer) {
  selectedServer.value = server
  consoleModalOpen.value = true
}

function onSaved(server: GameServer) {
  snackbar.value = { open: true, text: `Server "${server.name}" saved`, color: 'success' }
}

/**
 * Whether pick-up games may take this server. One switch, because on match
 * nights a running PUG would make a tournament match wait for the server.
 */
async function toggleAllowPugs(server: GameServer, allow: boolean) {
  pugToggleId.value = server.id
  try {
    await store.updateServer(server.id, { allow_pugs: allow })
    snackbar.value = {
      open: true,
      text: allow
        ? `Pick-up games can use "${server.name}" again`
        : `Pick-up games are off on "${server.name}": tournament matches only`,
      color: 'success',
    }
  } catch {
    snackbar.value = {
      open: true,
      text: store.updateServerState.error || 'Failed to change the pick-up games setting',
      color: 'error',
    }
  } finally {
    pugToggleId.value = null
  }
}

function confirmRevoke(server: GameServer) {
  confirmDialog.confirm({
    title: 'Revoke agent certificates?',
    message:
      `The agent on "${server.name}" will be disconnected immediately and ` +
      'cannot reconnect until it re-enrolls with a fresh token.',
    action: 'Revoke',
    color: 'error',
    handler: async () => {
      const count = await store.revokeAgent(server.id)
      snackbar.value = {
        open: true,
        text: `Revoked ${count} certificate(s) for "${server.name}"`,
        color: 'success',
      }
    },
  })
}

function confirmDelete(server: GameServer) {
  confirmDialog.confirm({
    title: 'Delete game server?',
    message:
      `"${server.name}" will be removed from the registry. ` +
      'Deletion is refused while the server is busy with a match.',
    action: 'Delete',
    color: 'error',
    handler: async () => {
      await store.deleteServer(server.id)
      snackbar.value = { open: true, text: `Server "${server.name}" deleted`, color: 'success' }
    },
  })
}

onMounted(refresh)
</script>

<style scoped>
/* Wide tables scroll within themselves; the page never scrolls sideways. */
.table-scroll {
  overflow-x: auto;
}
</style>
