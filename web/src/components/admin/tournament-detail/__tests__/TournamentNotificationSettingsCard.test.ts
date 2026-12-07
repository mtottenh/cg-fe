import { describe, it, expect, afterEach, beforeEach, vi, type Mock } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api')>()
  return {
    ...actual,
    api: { GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn(), PATCH: vi.fn() },
  }
})

import { api } from '@/api'
import TournamentNotificationSettingsCard from '@/components/admin/tournament-detail/TournamentNotificationSettingsCard.vue'
import { SnackbarKey, createSnackbar } from '@/composables/useSnackbar'

/**
 * The Discord webhook URL is a secret: the API never returns it, and the card
 * must never display one — only "configured (…hint)". Saving sends the URL
 * only when the admin typed a new one (or null to remove it).
 */

const mockGet = api.GET as unknown as Mock
const mockPut = api.PUT as unknown as Mock
const mockPost = api.POST as unknown as Mock
const vuetify = createVuetify({ components, directives })
const WEBHOOK = 'https://discord.com/api/webhooks/123/secret-token-abc123'

let wrapper: VueWrapper | null = null
async function mountCard(settings: Record<string, unknown>) {
  mockGet.mockResolvedValueOnce({ data: { data: settings } })
  wrapper = mount(TournamentNotificationSettingsCard, {
    global: {
      plugins: [createPinia(), vuetify],
      provide: { [SnackbarKey as symbol]: createSnackbar() },
    },
    props: { tournamentId: 'tour-1' },
  })
  await flushPromises()
  return wrapper
}

const byId = (w: VueWrapper, id: string) => w.find(`[data-testid="${id}"]`)

describe('TournamentNotificationSettingsCard', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockPut.mockReset()
    mockPost.mockReset()
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
  })

  it('shows a configured webhook by its hint only, never a URL', async () => {
    const w = await mountCard({ discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' })
    expect(mockGet).toHaveBeenCalledWith('/v1/admin/tournaments/{tournament_id}/notification-settings', {
      params: { path: { tournament_id: 'tour-1' } },
    })
    expect(byId(w, 'notification-webhook-configured').text()).toContain('…abc123')
    expect(byId(w, 'notification-webhook-url').exists()).toBe(false)
    expect(w.html()).not.toContain('discord.com/api/webhooks')
  })

  it('rejects a non-Discord URL before saving', async () => {
    const w = await mountCard({ discord_enabled: false, discord_webhook_configured: false })
    await byId(w, 'notification-webhook-url').find('input').setValue('https://evil.example/hook')
    expect(w.text()).toContain('Use a Discord webhook URL')
    expect(byId(w, 'notification-settings-save').attributes('disabled')).toBeDefined()
  })

  it('saves a new webhook and clears the field afterwards', async () => {
    const w = await mountCard({ discord_enabled: false, discord_webhook_configured: false })
    await byId(w, 'notification-webhook-url').find('input').setValue(WEBHOOK)
    await byId(w, 'notification-discord-enabled').find('input').setValue(true)
    mockPut.mockResolvedValueOnce({
      data: { data: { discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' } },
    })
    await byId(w, 'notification-settings-save').trigger('click')
    await flushPromises()
    expect(mockPut).toHaveBeenCalledWith('/v1/admin/tournaments/{tournament_id}/notification-settings', {
      params: { path: { tournament_id: 'tour-1' } },
      body: { discord_enabled: true, discord_webhook_url: WEBHOOK },
    })
    expect(byId(w, 'notification-webhook-url').exists()).toBe(false)
    expect(byId(w, 'notification-webhook-configured').text()).toContain('…abc123')
  })

  it('adding the first webhook turns posting on without touching the switch', async () => {
    const w = await mountCard({ discord_enabled: false, discord_webhook_configured: false })
    await byId(w, 'notification-webhook-url').find('input').setValue(WEBHOOK)
    mockPut.mockResolvedValueOnce({
      data: { data: { discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' } },
    })
    await byId(w, 'notification-settings-save').trigger('click')
    await flushPromises()
    expect(mockPut.mock.calls[0]![1].body).toEqual({ discord_enabled: true, discord_webhook_url: WEBHOOK })
    expect(byId(w, 'notification-discord-off-warning').exists()).toBe(false)
  })

  it('warns when a webhook is saved but posting is off', async () => {
    const w = await mountCard({ discord_enabled: false, discord_webhook_configured: true, discord_webhook_hint: 'abc123' })
    expect(byId(w, 'notification-discord-off-warning').text()).toContain('Posting to Discord is off')
  })

  it('toggling only the switch does not resend the URL', async () => {
    const w = await mountCard({ discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' })
    await byId(w, 'notification-discord-enabled').find('input').setValue(false)
    mockPut.mockResolvedValueOnce({
      data: { data: { discord_enabled: false, discord_webhook_configured: true, discord_webhook_hint: 'abc123' } },
    })
    await byId(w, 'notification-settings-save').trigger('click')
    await flushPromises()
    expect(mockPut.mock.calls[0]![1].body).toEqual({ discord_enabled: false })
  })

  it('removes the webhook with null and switches Discord off', async () => {
    const w = await mountCard({ discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' })
    await byId(w, 'notification-webhook-remove').trigger('click')
    mockPut.mockResolvedValueOnce({ data: { data: { discord_enabled: false, discord_webhook_configured: false } } })
    await byId(w, 'notification-settings-save').trigger('click')
    await flushPromises()
    expect(mockPut.mock.calls[0]![1].body).toEqual({ discord_enabled: false, discord_webhook_url: null })
  })

  it.each([
    [{ delivered: true }, 'Test message delivered.'],
    [{ delivered: false, detail: 'Discord answered 404' }, 'Test message not delivered. Discord answered 404'],
  ])('shows the test result verbatim (%o)', async (result, text) => {
    const w = await mountCard({ discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' })
    mockPost.mockResolvedValueOnce({ data: { data: result } })
    await byId(w, 'notification-settings-test').trigger('click')
    await flushPromises()
    expect(mockPost).toHaveBeenCalledWith('/v1/admin/tournaments/{tournament_id}/notification-settings/test', {
      params: { path: { tournament_id: 'tour-1' } },
    })
    expect(byId(w, 'notification-test-result').text()).toBe(text)
  })

  describe('delivery health', () => {
    const configured = { discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' }
    const health = (over: Record<string, unknown>) => ({
      state: 'healthy',
      webhook_broken: false,
      webhook_unreadable: false,
      delivery_paused: false,
      pending_count: 0,
      consecutive_rate_limits: 0,
      ...over,
    })

    it('says a deleted webhook stopped posting and must be replaced', async () => {
      const w = await mountCard({
        ...configured,
        delivery: health({ state: 'broken', webhook_broken: true, broken_reason: 'webhook_deleted', pending_count: 2 }),
      })
      const alert = byId(w, 'notification-delivery-health')
      expect(alert.attributes('data-state')).toBe('broken')
      expect(alert.text()).toContain('Discord says this webhook was deleted.')
      expect(alert.text()).toContain('paste its URL')
      expect(alert.text()).toContain('2 posts are waiting')
    })

    it('says when Discord keeps rate-limiting the webhook', async () => {
      const w = await mountCard({ ...configured, delivery: health({ state: 'rate_limited', consecutive_rate_limits: 6 }) })
      expect(byId(w, 'notification-delivery-health').text()).toContain('refused the last 6 posts in a row')
    })

    it('shows the last error while failing', async () => {
      const w = await mountCard({
        ...configured,
        delivery: health({ state: 'failing', last_error: 'Discord answered HTTP 502', pending_count: 1 }),
      })
      const text = byId(w, 'notification-delivery-health').text()
      expect(text).toContain('will be retried')
      expect(text).toContain('Discord answered HTTP 502')
      expect(text).toContain('1 post is waiting')
    })

    it('says nothing extra when no webhook is configured', async () => {
      const w = await mountCard({
        discord_enabled: false,
        discord_webhook_configured: false,
        delivery: health({ state: 'not_configured' }),
      })
      expect(byId(w, 'notification-delivery-health').exists()).toBe(false)
      expect(byId(w, 'notification-deliveries').exists()).toBe(false)
    })
  })

  it('shows the test cooldown from Retry-After and disables the button', async () => {
    const w = await mountCard({ discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' })
    mockPost.mockResolvedValueOnce({
      error: { status: 429, detail: 'A test message was sent recently' },
      response: { status: 429, headers: new Headers({ 'retry-after': '17' }) },
    })
    await byId(w, 'notification-settings-test').trigger('click')
    await flushPromises()
    expect(byId(w, 'notification-test-cooldown').text()).toContain('Try again in 17 seconds')
    expect(byId(w, 'notification-test-result').exists()).toBe(false)
    expect(byId(w, 'notification-settings-test').attributes('disabled')).toBeDefined()
  })

  it('lists recent posts and retries a failed one', async () => {
    const w = await mountCard({ discord_enabled: true, discord_webhook_configured: true, discord_webhook_hint: 'abc123' })
    const failed = {
      id: 'd-1', kind: 'match_live', status: 'failed', title: 'Match live', attempts: 8,
      created_at: '2026-12-06T20:00:00Z', expires_at: '2026-12-06T22:00:00Z',
      last_error: 'gave up after 8 attempts: Discord answered HTTP 502', retryable: true,
    }
    const sent = {
      id: 'd-2', kind: 'map_result', status: 'sent', title: 'Map result', attempts: 0,
      created_at: '2026-12-06T20:30:00Z', expires_at: '2026-12-07T08:30:00Z',
      sent_at: '2026-12-06T20:30:01Z', retryable: false,
    }
    mockGet.mockImplementation(async (path: string) =>
      path.endsWith('/notification-deliveries')
        ? { data: { data: { items: [sent, failed] } } }
        : { data: { data: { discord_enabled: true, discord_webhook_configured: true } } })
    await byId(w, 'notification-deliveries-toggle').trigger('click')
    await flushPromises()
    expect(mockGet).toHaveBeenCalledWith('/v1/admin/tournaments/{tournament_id}/notification-deliveries', {
      params: { path: { tournament_id: 'tour-1' }, query: { limit: 10 } },
    })
    expect(byId(w, 'notification-delivery-d-1').text()).toContain('Failed')
    expect(byId(w, 'notification-delivery-d-1').text()).toContain('HTTP 502')
    expect(byId(w, 'notification-delivery-d-2').text()).toContain('Sent')
    expect(byId(w, 'notification-delivery-retry-d-2').exists()).toBe(false)

    mockPost.mockResolvedValueOnce({ data: { data: { ...failed, status: 'pending', retryable: false } } })
    await byId(w, 'notification-delivery-retry-d-1').trigger('click')
    await flushPromises()
    expect(mockPost).toHaveBeenCalledWith(
      '/v1/admin/tournaments/{tournament_id}/notification-deliveries/{delivery_id}/retry',
      { params: { path: { tournament_id: 'tour-1', delivery_id: 'd-1' } } },
    )
    // Reloaded afterwards.
    expect(mockGet.mock.calls.filter(([p]) => String(p).endsWith('/notification-deliveries'))).toHaveLength(2)
  })
})
