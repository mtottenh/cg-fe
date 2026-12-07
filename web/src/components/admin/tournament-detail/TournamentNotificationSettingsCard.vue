<template>
  <v-card variant="outlined" class="mt-4" data-testid="notification-settings-card">
    <v-card-title class="text-subtitle-1">
      <v-icon class="mr-2">mdi-bell-ring-outline</v-icon>
      Notifications
    </v-card-title>
    <v-card-text>
      <p class="text-caption text-medium-emphasis mb-3">
        Players always get notifications on the site. A Discord channel webhook
        also posts match times, check-in, server ready, matches going live, map
        results and final results to a channel.
      </p>

      <v-alert
        v-if="loadError"
        type="error"
        variant="tonal"
        density="compact"
        class="mb-3"
        data-testid="notification-settings-load-error"
      >
        {{ loadError }}
      </v-alert>

      <v-switch
        v-model="enabled"
        color="primary"
        density="compact"
        hide-details
        label="Post to Discord"
        aria-label="Post notifications to Discord"
        :disabled="!configuredAfterSave"
        data-testid="notification-discord-enabled"
      />
      <p v-if="!configuredAfterSave" class="text-caption text-medium-emphasis mb-2">
        Add a webhook URL first.
      </p>

      <v-alert
        v-if="settings?.discord_webhook_configured && !settings.discord_enabled && !removing"
        type="warning"
        variant="tonal"
        density="compact"
        class="my-2"
        data-testid="notification-discord-off-warning"
      >
        Posting to Discord is off, so match updates are not sent to the channel
        (test messages still are). Turn on “Post to Discord” and save.
      </v-alert>

      <v-alert
        v-if="health"
        :type="health.tone"
        variant="tonal"
        density="compact"
        class="my-2"
        data-testid="notification-delivery-health"
        :data-state="settings?.delivery?.state"
      >
        <div class="font-weight-medium">{{ health.title }}</div>
        <div v-if="health.detail" class="text-body-2">{{ health.detail }}</div>
      </v-alert>

      <div v-if="settings?.discord_webhook_configured && !replacing && !removing" class="d-flex align-center ga-2 my-2" data-testid="notification-webhook-configured">
        <v-icon color="success" size="small">mdi-check-circle</v-icon>
        <span class="text-body-2">
          Webhook configured<template v-if="settings.discord_webhook_hint"> (…{{ settings.discord_webhook_hint }})</template>
        </span>
        <v-spacer />
        <v-btn size="small" variant="text" data-testid="notification-webhook-replace" @click="replacing = true">Replace</v-btn>
        <v-btn size="small" variant="text" color="error" data-testid="notification-webhook-remove" @click="removing = true">Remove</v-btn>
      </div>
      <v-alert
        v-if="removing"
        type="warning"
        variant="tonal"
        density="compact"
        class="my-2"
        data-testid="notification-webhook-removing"
      >
        The webhook will be removed when you save.
        <template #append>
          <v-btn size="small" variant="text" @click="removing = false">Undo</v-btn>
        </template>
      </v-alert>

      <v-text-field
        v-if="!settings?.discord_webhook_configured || replacing"
        v-model="webhookUrl"
        type="password"
        autocomplete="off"
        label="Discord webhook URL"
        aria-label="Discord webhook URL"
        placeholder="https://discord.com/api/webhooks/…"
        hint="Discord channel → Edit channel → Integrations → Webhooks → Copy webhook URL. It is stored and never shown again."
        persistent-hint
        variant="outlined"
        density="compact"
        class="my-2"
        :error-messages="urlError"
        data-testid="notification-webhook-url"
      />

      <div class="d-flex flex-wrap ga-2 mt-3">
        <v-btn
          color="primary"
          :disabled="!dirty || !!urlError"
          :loading="store.saveSettingsState.loading"
          data-testid="notification-settings-save"
          @click="save"
        >
          Save
        </v-btn>
        <v-btn
          variant="tonal"
          :disabled="!settings?.discord_webhook_configured || dirty || testCoolingDown"
          :loading="store.testSettingsState.loading"
          data-testid="notification-settings-test"
          @click="sendTest"
        >
          Send test message
        </v-btn>
      </div>

      <v-alert
        v-if="testCooldownMessage"
        type="info"
        variant="tonal"
        density="compact"
        class="mt-3"
        data-testid="notification-test-cooldown"
      >
        {{ testCooldownMessage }}
      </v-alert>

      <v-alert
        v-if="testResult"
        :type="testResult.delivered ? 'success' : 'error'"
        variant="tonal"
        density="compact"
        class="mt-3"
        data-testid="notification-test-result"
      >
        {{ testResult.delivered ? 'Test message delivered.' : 'Test message not delivered.' }}
        <template v-if="testResult.detail"> {{ testResult.detail }}</template>
      </v-alert>

      <div v-if="settings?.discord_webhook_configured" class="mt-4" data-testid="notification-deliveries">
        <v-btn
          size="small"
          variant="text"
          :prepend-icon="showDeliveries ? 'mdi-chevron-up' : 'mdi-chevron-down'"
          :loading="store.deliveriesState.loading"
          data-testid="notification-deliveries-toggle"
          @click="toggleDeliveries"
        >
          Recent Discord posts
        </v-btn>
        <template v-if="showDeliveries">
          <v-alert
            v-if="deliveriesError"
            type="error"
            variant="tonal"
            density="compact"
            class="my-2"
            data-testid="notification-deliveries-error"
          >
            {{ deliveriesError }}
          </v-alert>
          <p
            v-else-if="deliveries.length === 0 && !store.deliveriesState.loading"
            class="text-caption text-medium-emphasis my-2"
            data-testid="notification-deliveries-empty"
          >
            Nothing has been queued for Discord yet.
          </p>
          <v-list v-else density="compact" class="py-0">
            <v-list-item
              v-for="d in deliveries"
              :key="d.id"
              class="px-0"
              :data-testid="`notification-delivery-${d.id}`"
            >
              <v-list-item-title class="d-flex align-center ga-2">
                <v-chip size="x-small" :color="deliveryStatusLabel(d.status).color" label>
                  {{ deliveryStatusLabel(d.status).label }}
                </v-chip>
                <span class="text-body-2">{{ d.title ?? d.kind }}</span>
              </v-list-item-title>
              <v-list-item-subtitle class="text-caption">
                {{ formatRelativeTime(d.sent_at ?? d.created_at) }}
                <template v-if="d.attempts > 0"> · {{ d.attempts }} failed {{ d.attempts === 1 ? 'attempt' : 'attempts' }}</template>
                <template v-if="d.last_error"> · {{ d.last_error }}</template>
              </v-list-item-subtitle>
              <template v-if="d.retryable" #append>
                <v-btn
                  size="small"
                  variant="text"
                  :loading="retrying === d.id"
                  :data-testid="`notification-delivery-retry-${d.id}`"
                  @click="retry(d.id)"
                >
                  Retry
                </v-btn>
              </template>
            </v-list-item>
          </v-list>
        </template>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useActionFeedback } from '@/composables/useActionFeedback'
import {
  TestCooldownError,
  useNotificationsStore,
  type NotificationDelivery,
  type NotificationTestResult,
  type TournamentNotificationSettings,
} from '@/stores/notifications'
import { describeDeliveryHealth, deliveryStatusLabel } from '@/utils/discordDeliveryHealth'
import { discordWebhookProblem } from '@/utils/discordWebhook'
import { formatRelativeTime } from '@/utils/formatters'

const props = defineProps<{
  tournamentId: string
}>()

const store = useNotificationsStore()
const feedback = useActionFeedback()

const settings = ref<TournamentNotificationSettings | null>(null)
const loadError = ref<string | null>(null)
const enabled = ref(false)
const webhookUrl = ref('')
const replacing = ref(false)
const removing = ref(false)
const testResult = ref<NotificationTestResult | null>(null)
const testCooldownMessage = ref<string | null>(null)
const testCoolingDown = ref(false)
let cooldownTimer: ReturnType<typeof setTimeout> | null = null
const showDeliveries = ref(false)
const deliveries = ref<NotificationDelivery[]>([])
const deliveriesError = ref<string | null>(null)
const retrying = ref<string | null>(null)

const health = computed(() => describeDeliveryHealth(settings.value?.delivery))

function clearCooldown() {
  if (cooldownTimer) clearTimeout(cooldownTimer)
  cooldownTimer = null
  testCoolingDown.value = false
  testCooldownMessage.value = null
}
onBeforeUnmount(clearCooldown)

function reset(from: TournamentNotificationSettings | null) {
  settings.value = from
  enabled.value = from?.discord_enabled ?? false
  webhookUrl.value = ''
  replacing.value = false
  removing.value = false
}

async function load() {
  loadError.value = null
  testResult.value = null
  clearCooldown()
  showDeliveries.value = false
  deliveries.value = []
  try {
    reset(await store.fetchTournamentSettings(props.tournamentId))
  } catch (e) {
    reset(null)
    loadError.value = store.settingsState.error ?? (e instanceof Error ? e.message : 'Failed to load')
  }
}
watch(() => props.tournamentId, () => void load(), { immediate: true })

const urlError = computed(() => {
  const raw = webhookUrl.value.trim()
  return raw ? discordWebhookProblem(raw) : null
})

/** Whether a webhook will exist once the current form is saved. */
const configuredAfterSave = computed(() => {
  if (removing.value) return false
  if (webhookUrl.value.trim()) return true
  return settings.value?.discord_webhook_configured ?? false
})

// Posting to Discord without a webhook is meaningless; switch it off. Adding
// the first webhook switches it on: somebody pasting a URL wants posts, and a
// saved webhook with posting off looks set up (the test message arrives) while
// nothing else is ever sent.
watch(configuredAfterSave, (configured) => {
  if (!configured) enabled.value = false
  else if (!settings.value?.discord_webhook_configured) enabled.value = true
})

const dirty = computed(() =>
  removing.value
  || webhookUrl.value.trim() !== ''
  || enabled.value !== (settings.value?.discord_enabled ?? false),
)

async function save() {
  if (!dirty.value || urlError.value) return
  const url = webhookUrl.value.trim()
  const body: { discord_enabled: boolean; discord_webhook_url?: string | null } = {
    discord_enabled: enabled.value && configuredAfterSave.value,
  }
  if (removing.value) body.discord_webhook_url = null
  else if (url) body.discord_webhook_url = url
  await feedback.run(
    async () => {
      reset(await store.saveTournamentSettings(props.tournamentId, body))
      testResult.value = null
    },
    {
      success: 'Notification settings saved',
      failureFallback: 'Failed to save the notification settings',
      errorSource: store.saveSettingsState,
    },
  )
}

async function sendTest() {
  testResult.value = null
  clearCooldown()
  try {
    testResult.value = await store.sendTestNotification(props.tournamentId)
    await refreshSettings()
  } catch (e) {
    if (e instanceof TestCooldownError) {
      // One test per 30 s per tournament: say when the next one can go.
      testCooldownMessage.value = e.message
      testCoolingDown.value = true
      cooldownTimer = setTimeout(clearCooldown, e.retryAfterSeconds * 1000)
      return
    }
    testResult.value = {
      delivered: false,
      detail: store.testSettingsState.error ?? 'The request failed.',
    }
  }
}

/** Reload the delivery health without touching the form. */
async function refreshSettings() {
  try {
    const fresh = await store.fetchTournamentSettings(props.tournamentId)
    if (settings.value && fresh) settings.value = { ...settings.value, delivery: fresh.delivery }
  } catch {
    // Health is informational; the form stays as it is.
  }
}

async function loadDeliveries() {
  deliveriesError.value = null
  try {
    deliveries.value = await store.fetchDeliveries(props.tournamentId)
  } catch (e) {
    deliveriesError.value = store.deliveriesState.error ?? (e instanceof Error ? e.message : 'Failed to load')
  }
}

async function toggleDeliveries() {
  showDeliveries.value = !showDeliveries.value
  if (showDeliveries.value) await loadDeliveries()
}

async function retry(deliveryId: string) {
  retrying.value = deliveryId
  try {
    await feedback.run(
      async () => {
        await store.retryDelivery(props.tournamentId, deliveryId)
      },
      {
        success: 'The post was queued again',
        failureFallback: 'Failed to retry the post',
        errorSource: store.retryDeliveryState,
      },
    )
  } finally {
    retrying.value = null
  }
  await Promise.all([loadDeliveries(), refreshSettings()])
}
</script>
