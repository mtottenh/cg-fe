import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, getAuthToken } from '@/api'
import { createActionState, unwrapApi, withActionState } from '@/stores/helpers/apiAction'
import type { components } from '@/api/types'

export type PortalNotification = components['schemas']['NotificationResponse']
export type TournamentNotificationSettings =
  components['schemas']['NotificationSettingsResponse']
export type NotificationTestResult = components['schemas']['NotificationTestResponse']
export type DiscordDeliveryHealth = components['schemas']['DiscordDeliveryHealth']
export type DiscordDeliveryState = components['schemas']['DiscordDeliveryState']
export type NotificationDelivery = components['schemas']['NotificationDeliveryResponse']

/**
 * The API refused a test message because one was sent less than 30 s ago
 * (HTTP 429). `retryAfterSeconds` comes from the Retry-After header.
 */
export class TestCooldownError extends Error {
  readonly retryAfterSeconds: number

  constructor(retryAfterSeconds: number) {
    super(`A test message was sent recently. Try again in ${retryAfterSeconds} seconds.`)
    this.name = 'TestCooldownError'
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/** Seconds from a Retry-After header (delta-seconds form), at least 1. */
export function retryAfterSeconds(header: string | null | undefined, fallback = 30): number {
  const n = Number.parseInt(header ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/**
 * The current user's notifications (match times, check-in, server ready, …).
 *
 * The header bell polls `unread-count` (cheap) and only fetches the list when
 * the menu opens or a new notification has arrived (`latest_id` changed).
 */
export const useNotificationsStore = defineStore('notifications', () => {
  const items = ref<PortalNotification[]>([])
  const unreadCount = ref(0)
  const latestId = ref<string | null>(null)
  const hasMore = ref(false)
  /** `latest_id` the loaded list reflects; a different `latestId` means it is stale. */
  const listedLatestId = ref<string | null>(null)

  const fetchCountState = createActionState()
  const fetchListState = createActionState()
  const markReadState = createActionState()

  const listIsStale = computed(() => latestId.value !== listedLatestId.value)

  async function fetchUnreadCount() {
    if (!getAuthToken()) return null
    return withActionState(fetchCountState, async () => {
      const result = await unwrapApi(api.GET('/v1/me/notifications/unread-count'))
      unreadCount.value = result.data.unread_count
      latestId.value = result.data.latest_id ?? null
      return result.data
    }, 'Failed to fetch notifications')
  }

  async function fetchNotifications(limit = 30) {
    if (!getAuthToken()) return []
    return withActionState(fetchListState, async () => {
      const result = await unwrapApi(api.GET('/v1/me/notifications', {
        params: { query: { limit } },
      }))
      items.value = result.data.items
      unreadCount.value = result.data.unread_count
      hasMore.value = result.data.has_more
      latestId.value = result.data.items[0]?.id ?? latestId.value
      listedLatestId.value = latestId.value
      return result.data.items
    }, 'Failed to fetch notifications')
  }

  /** Mark some (or all) read. Updates the list and count before the server answers. */
  async function markRead(target: { ids: string[] } | { all: true }) {
    const now = new Date().toISOString()
    const ids = 'ids' in target ? new Set(target.ids) : null
    let newlyRead = 0
    items.value = items.value.map((n) => {
      if (n.read_at || (ids && !ids.has(n.id))) return n
      newlyRead++
      return { ...n, read_at: now }
    })
    unreadCount.value = ids ? Math.max(0, unreadCount.value - newlyRead) : 0
    if (ids && ids.size === 0) return 0

    return withActionState(markReadState, async () => {
      const body = 'ids' in target ? { ids: target.ids } : { all: true }
      const result = await unwrapApi(api.POST('/v1/me/notifications/read', { body }))
      return result.data.updated
    }, 'Failed to mark notifications read')
  }

  // --- Admin: per-tournament Discord settings ------------------------------

  const settingsState = createActionState()
  const saveSettingsState = createActionState()
  const testSettingsState = createActionState()

  async function fetchTournamentSettings(tournamentId: string) {
    return withActionState(settingsState, async () => {
      const result = await unwrapApi(api.GET(
        '/v1/admin/tournaments/{tournament_id}/notification-settings',
        { params: { path: { tournament_id: tournamentId } } },
      ))
      return result.data
    }, 'Failed to load notification settings')
  }

  async function saveTournamentSettings(
    tournamentId: string,
    body: components['schemas']['UpdateNotificationSettingsRequest'],
  ) {
    return withActionState(saveSettingsState, async () => {
      const result = await unwrapApi(api.PUT(
        '/v1/admin/tournaments/{tournament_id}/notification-settings',
        { params: { path: { tournament_id: tournamentId } }, body },
      ))
      return result.data
    }, 'Failed to save notification settings')
  }

  async function sendTestNotification(tournamentId: string) {
    return withActionState(testSettingsState, async () => {
      const call = api.POST(
        '/v1/admin/tournaments/{tournament_id}/notification-settings/test',
        { params: { path: { tournament_id: tournamentId } } },
      )
      const { response } = await call
      if (response?.status === 429) {
        throw new TestCooldownError(retryAfterSeconds(response.headers.get('retry-after')))
      }
      const result = await unwrapApi(call)
      return result.data
    }, 'Failed to send the test message')
  }

  // --- Admin: the tournament channel's delivery queue -----------------------

  const deliveriesState = createActionState()
  const retryDeliveryState = createActionState()

  async function fetchDeliveries(tournamentId: string, limit = 10) {
    return withActionState(deliveriesState, async () => {
      const result = await unwrapApi(api.GET(
        '/v1/admin/tournaments/{tournament_id}/notification-deliveries',
        { params: { path: { tournament_id: tournamentId }, query: { limit } } },
      ))
      return result.data.items
    }, 'Failed to load recent Discord posts')
  }

  async function retryDelivery(tournamentId: string, deliveryId: string) {
    return withActionState(retryDeliveryState, async () => {
      const result = await unwrapApi(api.POST(
        '/v1/admin/tournaments/{tournament_id}/notification-deliveries/{delivery_id}/retry',
        { params: { path: { tournament_id: tournamentId, delivery_id: deliveryId } } },
      ))
      return result.data
    }, 'Failed to retry the Discord post')
  }

  function $reset() {
    items.value = []
    unreadCount.value = 0
    latestId.value = null
    listedLatestId.value = null
    hasMore.value = false
    for (const s of [
      fetchCountState, fetchListState, markReadState, settingsState, saveSettingsState,
      testSettingsState, deliveriesState, retryDeliveryState,
    ]) {
      s.loading = false
      s.error = null
    }
  }

  return {
    items,
    unreadCount,
    latestId,
    hasMore,
    listIsStale,
    fetchCountState,
    fetchListState,
    markReadState,
    settingsState,
    saveSettingsState,
    testSettingsState,
    deliveriesState,
    retryDeliveryState,
    fetchUnreadCount,
    fetchNotifications,
    markRead,
    fetchTournamentSettings,
    saveTournamentSettings,
    sendTestNotification,
    fetchDeliveries,
    retryDelivery,
    $reset,
  }
})
