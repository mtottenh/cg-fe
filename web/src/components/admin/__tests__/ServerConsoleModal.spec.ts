import { describe, it, expect, afterEach, beforeEach, vi, type Mock } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import ServerConsoleModal from '@/components/admin/ServerConsoleModal.vue'
import type { GameServer } from '@/stores/gameServers'
import type { ConsoleLogEntry, ConsoleSnapshot } from '@/stores/serverConsole'
import type { PasswordCheck } from '@/utils/passwordCheck'

/**
 * The console modal's rendering rules, which no e2e test can reach: the
 * e2e stack has no game-server agent, so the endpoints behind the modal
 * answer 409 there. What this proves:
 *   - an offline agent disables every action and says since when;
 *   - the Players tab joins Steam ids to portal players and greys bots;
 *   - a refused raw command lands in the log with its reason, and the
 *     Refresh button asks for a live snapshot;
 *   - the sv_password badge and the break-glass "Re-apply match password"
 *     button (enabled only with a connected, new-enough agent and a loaded
 *     match; result and 409/422 shown), and system rows in the history.
 */

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api')>()
  return {
    ...actual,
    api: { GET: vi.fn(), POST: vi.fn(), PUT: vi.fn(), DELETE: vi.fn(), PATCH: vi.fn() },
  }
})

import { api } from '@/api'

const mockGet = api.GET as unknown as Mock
const mockPost = api.POST as unknown as Mock

const vuetify = createVuetify({ components, directives })

const server: GameServer = {
  id: 'srv-1',
  name: 'eu-west-1',
  game_id: 'game-cs2',
  ip_address: '203.0.113.10',
  port: 27015,
  gotv_port: 27020,
  region: 'eu-west',
  enabled: true,
  allow_pugs: true,
  status: 'available',
  current_match_id: null,
  agent_connected: true,
  has_demo_token: true,
  agent_version: '0.2.0',
  agent_cert_expires_at: null,
  last_heartbeat_at: '2026-09-05T12:00:00Z',
  last_gamestate: 'none',
  last_map: 'de_mirage',
  last_player_count: 2,
  last_status_at: '2026-09-05T12:00:00Z',
  enrollment_open: false,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-05T12:00:00Z',
}

function snapshot(overrides: Partial<ConsoleSnapshot> = {}): ConsoleSnapshot {
  return {
    server_id: 'srv-1',
    server_name: 'eu-west-1',
    server_status: 'available',
    agent: {
      connected: true,
      version: '0.2.0',
      heartbeat_at: '2026-09-05T12:00:00Z',
      rcon_ok: true,
      reports_status: true,
    },
    gamestate: 'none',
    status: {
      hostname: 'CS2 10 Mans #1',
      map: 'de_mirage',
      humans: 2,
      bots: 1,
      max_players: 12,
      players: [
        { userid: 0, name: 'Kyle', steam_id64: null, bot: true, connected_secs: null, ping: 0, loss: 0, state: 'active', player: null },
        { userid: 2, name: 'Player One', steam_id64: '76561197972611406', bot: false, connected_secs: 323, ping: 31, loss: 0, state: 'active', player: { id: 'pl-1', display_name: 'One' } },
        { userid: 3, name: 'Stranger', steam_id64: '76561197960265729', bot: false, connected_secs: 12, ping: 58, loss: 2, state: 'active', player: null },
      ],
    },
    raw_status: 'map     : de_mirage',
    status_at: '2026-09-05T12:00:00Z',
    live: false,
    live_error: null,
    reservation: null,
    holds: [],
    ...overrides,
  }
}

function ok<T>(data: T) {
  return { data: { data, meta: { request_id: 'test' } }, error: undefined }
}

/** Route GET calls by path so the modal's three loads each get an answer. */
function answerGets(snap: ConsoleSnapshot, history: ConsoleLogEntry[] = []) {
  mockGet.mockImplementation((path: string) => {
    if (path.endsWith('/console')) return Promise.resolve(ok(snap))
    if (path.endsWith('/console/history')) return Promise.resolve(ok(history))
    if (path.endsWith('/maps')) return Promise.resolve(ok([]))
    return Promise.resolve(ok(null))
  })
}

let wrapper: VueWrapper | null = null

/**
 * Stands in for the confirm dialog: shows its message and confirms on a
 * click, so a test can walk a confirmed action end to end.
 */
const ConfirmStub = {
  props: ['dialog'],
  template: `<div v-if="dialog.state.open" data-testid="confirm-stub">
    <span data-testid="confirm-title">{{ dialog.state.title }}</span>
    <span data-testid="confirm-message">{{ dialog.state.message }}</span>
    <button data-testid="confirm-go" @click="dialog.execute()">go</button>
  </div>`,
}

function mountModal() {
  wrapper = mount(ServerConsoleModal, {
    props: { modelValue: true, server },
    global: {
      plugins: [vuetify],
      stubs: { RouterLink: { template: '<a><slot /></a>' }, ConfirmDialogHost: ConfirmStub },
    },
    attachTo: document.body,
  })
  return wrapper
}

/** v-dialog teleports its content; query the document, not the wrapper. */
function byTestId(id: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="${id}"]`)
}

function allByTestId(id: string): HTMLElement[] {
  return Array.from(document.body.querySelectorAll(`[data-testid="${id}"]`))
}

/** Vuetify hands `data-*` to the native input; be indifferent to where it landed. */
function inputOf(id: string): HTMLInputElement {
  const el = byTestId(id)
  if (!el) throw new Error(`no element with data-testid ${id}`)
  return (el.tagName === 'INPUT' ? el : el.querySelector('input')) as HTMLInputElement
}

/** Tabs render their window lazily; click the tab and let it settle. */
async function switchTab(id: string) {
  const tab = byTestId(id)
  if (!tab) throw new Error(`no tab ${id}`)
  tab.click()
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await flushPromises()
}

describe('ServerConsoleModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mockGet.mockReset()
    mockPost.mockReset()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('reads the stored snapshot first and shows the map, players and agent line', async () => {
    answerGets(snapshot())
    mountModal()
    await flushPromises()

    const snapshotCall = mockGet.mock.calls.find(([path]) => String(path).endsWith('/console'))
    expect(snapshotCall?.[1]).toEqual({ params: { path: { server_id: 'srv-1' }, query: { live: false } } })
    expect(byTestId('console-header')?.textContent).toContain('agent 0.2.0')
    expect(byTestId('console-header')?.textContent).toContain('2 players of 12, 1 bot')
    expect(byTestId('console-rcon')?.textContent).toBe('rcon ok')
    expect(byTestId('console-reservation')?.textContent).toContain('No match loaded')
    expect(byTestId('console-offline')).toBeNull()
    expect((byTestId('action-pause') as HTMLButtonElement).disabled).toBe(false)
  })

  it('with the agent offline every action is disabled and the alert says since when', async () => {
    answerGets(
      snapshot({
        server_status: 'offline',
        agent: { connected: false, version: '0.2.0', heartbeat_at: '2026-09-05T11:00:00Z', rcon_ok: true, reports_status: true },
      }),
    )
    mountModal()
    await flushPromises()

    expect(byTestId('console-offline')?.textContent).toContain('Agent offline since')
    for (const id of ['action-pause', 'action-unpause', 'action-force-start', 'action-end-match', 'action-kick-bots', 'console-refresh']) {
      expect((byTestId(id) as HTMLButtonElement).disabled, id).toBe(true)
    }
    // The stored status still shows, so an admin can see who was on.
    expect(byTestId('console-header')?.textContent).toContain('2 players')
  })

  it('the Players tab joins Steam ids to portal players, greys bots and offers Kick to humans', async () => {
    answerGets(snapshot())
    mountModal()
    await flushPromises()

    await switchTab('console-tab-players')

    const rows = allByTestId('console-player-row')
    expect(rows).toHaveLength(3)
    expect(rows[0]?.textContent).toContain('BOT')
    expect(rows[0]?.classList.contains('text-medium-emphasis')).toBe(true)
    expect(rows[1]?.textContent).toContain('One')
    expect(rows[1]?.textContent).toContain('76561197972611406')
    expect(rows[1]?.textContent).toContain('5:23')
    expect(rows[2]?.textContent).toContain('—')
    expect(allByTestId('player-kick')).toHaveLength(2)
  })

  it('a refused raw command lands in the log with its reason and nothing else changes', async () => {
    answerGets(snapshot())
    mockPost.mockResolvedValueOnce({ data: undefined, error: { status: 400, detail: 'rcon_password is portal-owned' } })
    mountModal()
    await flushPromises()

    await switchTab('console-tab-console')
    const input = inputOf('console-input')
    input.value = 'rcon_password hunter2'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    ;(byTestId('console-send') as HTMLButtonElement).click()
    await flushPromises()

    expect(mockPost).toHaveBeenCalledWith('/v1/admin/game-servers/{server_id}/command', {
      params: { path: { server_id: 'srv-1' } },
      body: { command: 'rcon_password hunter2' },
    })
    const log = byTestId('console-log')?.textContent ?? ''
    expect(log).toContain('rcon_password hunter2')
    expect(log).toContain('rcon_password is portal-owned')
    expect(byTestId('console-action-error')).toBeNull()
  })

  it('Refresh asks for a live snapshot', async () => {
    answerGets(snapshot())
    mountModal()
    await flushPromises()
    mockGet.mockClear()
    answerGets(snapshot({ live: true }))

    ;(byTestId('console-refresh') as HTMLButtonElement).click()
    await flushPromises()

    const liveCall = mockGet.mock.calls.find(([path]) => String(path).endsWith('/console'))
    expect(liveCall?.[1]).toEqual({ params: { path: { server_id: 'srv-1' }, query: { live: true } } })
  })
})

describe('ServerConsoleModal password check', () => {
  const reservation = {
    id: 'res-1',
    kind: 'match' as const,
    match_id: 'match-1234567890',
    matchzy_id: 42,
    status: 'live' as const,
  }

  function check(overrides: Partial<PasswordCheck> = {}): PasswordCheck {
    return {
      reservation_id: 'res-1',
      state: 'mismatch',
      checked_at: new Date(Date.now() - 20_000).toISOString(),
      mismatch_since: new Date(Date.now() - 180_000).toISOString(),
      fix_attempts: 2,
      fix_total: 2,
      last_fix_at: null,
      ...overrides,
    }
  }

  function agent(version = '0.4.0', connected = true) {
    return { connected, version, heartbeat_at: '2026-09-05T12:00:00Z', rcon_ok: true, reports_status: true }
  }

  function reapplyButton(): HTMLButtonElement {
    return byTestId('action-reapply-password') as HTMLButtonElement
  }

  function reapplyReason(): string | null {
    return byTestId('action-reapply-password-wrap')?.getAttribute('title') ?? null
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    mockGet.mockReset()
    mockPost.mockReset()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('shows a mismatch badge with its age and attempts, and offers the re-apply', async () => {
    answerGets(snapshot({ agent: agent(), reservation, password_check: check() }))
    mountModal()
    await flushPromises()

    const badge = byTestId('password-check-badge')
    expect(badge?.getAttribute('data-state')).toBe('mismatch')
    expect(badge?.textContent).toContain('Password MISMATCH since 3m ago · 2 attempts')
    expect(badge?.getAttribute('title')).toContain('refused')
    expect(reapplyButton().disabled).toBe(false)
  })

  it.each([
    ['ok', 'Password ok'],
    ['unknown', 'Password unknown'],
    ['unsupported', 'Password: agent too old'],
  ] as const)('renders the %s badge', async (state, label) => {
    answerGets(snapshot({ agent: agent(), reservation, password_check: check({ state }) }))
    mountModal()
    await flushPromises()

    const badge = byTestId('password-check-badge')
    expect(badge?.getAttribute('data-state')).toBe(state)
    expect(badge?.textContent).toContain(label)
    expect(badge?.getAttribute('title')).toBeTruthy()
  })

  it('shows no badge and disables the re-apply with no match loaded', async () => {
    answerGets(snapshot({ agent: agent(), reservation: null, password_check: null }))
    mountModal()
    await flushPromises()

    expect(byTestId('password-check-badge')).toBeNull()
    expect(reapplyButton().disabled).toBe(true)
    expect(reapplyReason()).toContain('No match is loaded')
  })

  it('disables the re-apply for a reservation still pending', async () => {
    answerGets(snapshot({ agent: agent(), reservation: { ...reservation, status: 'pending' }, password_check: check({ state: 'unknown' }) }))
    mountModal()
    await flushPromises()

    expect(reapplyButton().disabled).toBe(true)
    expect(reapplyReason()).toContain('No match is loaded')
  })

  it('disables the re-apply with the agent offline, and says so under a mismatch', async () => {
    answerGets(snapshot({ agent: agent('0.4.0', false), reservation, password_check: check() }))
    mountModal()
    await flushPromises()

    expect(reapplyButton().disabled).toBe(true)
    expect(reapplyReason()).toContain('agent is offline')
    expect(byTestId('reapply-blocked-reason')?.textContent).toContain('agent is offline')
  })

  it('disables the re-apply for an agent too old to set the password', async () => {
    answerGets(snapshot({ agent: agent('0.3.0'), reservation, password_check: check({ state: 'unsupported' }) }))
    mountModal()
    await flushPromises()

    expect(reapplyButton().disabled).toBe(true)
    expect(reapplyReason()).toContain('older than 0.4.0')
  })

  it('confirms, re-applies, shows the verified result and refreshes the snapshot', async () => {
    answerGets(snapshot({ agent: agent(), reservation, password_check: check() }))
    mockPost.mockResolvedValueOnce(
      ok({ applied: true, verified: true, error: null, password_check: check({ state: 'ok', mismatch_since: null }) }),
    )
    mountModal()
    await flushPromises()
    mockGet.mockClear()

    reapplyButton().click()
    await flushPromises()
    expect(mockPost).not.toHaveBeenCalled()
    const message = byTestId('confirm-message')?.textContent ?? ''
    expect(message).toContain('not rotated')
    expect(message).toContain('audit log')

    ;(byTestId('confirm-go') as HTMLButtonElement).click()
    await flushPromises()

    expect(mockPost).toHaveBeenCalledWith('/v1/admin/game-servers/{server_id}/password/reapply', {
      params: { path: { server_id: 'srv-1' } },
    })
    expect(byTestId('reapply-result')?.textContent).toContain('Re-applied and verified')
    const paths = mockGet.mock.calls.map(([path]) => String(path))
    expect(paths.some((p) => p.endsWith('/console'))).toBe(true)
    expect(paths.some((p) => p.endsWith('/console/history'))).toBe(true)
  })

  it.each([
    [{ applied: true, verified: false, error: null }, 'not verified'],
    [{ applied: true, verified: null, error: null }, 'inconclusive'],
    [{ applied: false, verified: null, error: 'timed out' }, 'was not applied: timed out'],
  ])('reports a re-apply of %o', async (outcome, text) => {
    answerGets(snapshot({ agent: agent(), reservation, password_check: check() }))
    mockPost.mockResolvedValueOnce(ok({ ...outcome, password_check: check() }))
    mountModal()
    await flushPromises()

    reapplyButton().click()
    await flushPromises()
    ;(byTestId('confirm-go') as HTMLButtonElement).click()
    await flushPromises()

    expect(byTestId('reapply-result')?.textContent).toContain(text)
  })

  it.each([
    [409, 'no match is loaded on this server', 'Cannot re-apply the match password: no match is loaded'],
    [422, 'needs portal-server-agent 0.4.0 or later', 'The agent is too old to set the password'],
  ])('explains a %i', async (status, detail, text) => {
    answerGets(snapshot({ agent: agent(), reservation, password_check: check() }))
    mockPost.mockResolvedValueOnce({ data: undefined, error: { status, detail } })
    mountModal()
    await flushPromises()

    reapplyButton().click()
    await flushPromises()
    ;(byTestId('confirm-go') as HTMLButtonElement).click()
    await flushPromises()

    expect(byTestId('reapply-result')?.textContent).toContain(text)
  })

  it('shows the portal\'s own commands as "system" in the history', async () => {
    const row = (overrides: Partial<ConsoleLogEntry>): ConsoleLogEntry => ({
      id: 'cmd-1',
      server_id: 'srv-1',
      reservation_id: 'res-1',
      admin_user_id: null,
      admin_username: null,
      kind: 'set_password',
      command: 'sv_password ****',
      output: 'applied; verified: true',
      ok: true,
      force: false,
      created_at: '2026-09-05T12:00:00Z',
      ...overrides,
    })
    answerGets(snapshot({ agent: agent(), reservation, password_check: check() }), [
      row({}),
      row({ id: 'cmd-2', admin_user_id: 'u-1', admin_username: 'alice', created_at: '2026-09-05T12:01:00Z' }),
    ])
    mountModal()
    await flushPromises()

    await switchTab('console-tab-console')
    const entries = Array.from(document.body.querySelectorAll('[data-kind="set_password"]')).map((e) => e.textContent ?? '')
    expect(entries).toHaveLength(2)
    expect(entries[0]).toContain('system')
    expect(entries[1]).toContain('alice')
    expect(entries[1]).not.toContain('system')
  })
})
