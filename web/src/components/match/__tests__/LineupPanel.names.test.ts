import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, flushPromises, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'

const apiGet = vi.fn()
vi.mock('@/api', () => ({
  api: { GET: (...args: unknown[]) => apiGet(...args), POST: vi.fn() },
  getAuthToken: () => 'token',
  ApiError: class ApiError extends Error {},
}))

import LineupPanel from '@/components/match/LineupPanel.vue'

const vuetify = createVuetify({ components, directives })

const P1 = '0193aaaa-0000-7000-8000-000000000001'
const P2 = '0193aaaa-0000-7000-8000-000000000002'

function lineup(registration: string, players: Array<Record<string, unknown>>) {
  return {
    registration_id: registration,
    status: 'locked',
    players_visible: true,
    short_handed: false,
    players: players.map((p, i) => ({
      id: `row-${registration}-${i}`,
      is_substitute: false,
      participation_status: 'confirmed',
      source: 'declared',
      was_rostered: true,
      ...p,
    })),
  }
}

let wrapper: VueWrapper | null = null
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})
beforeEach(() => {
  setActivePinia(createPinia())
  apiGet.mockReset()
})

async function mountPanel(props: Record<string, unknown> = {}) {
  wrapper = mount(LineupPanel, {
    props: {
      tournamentId: 't1',
      matchId: 'm1',
      participant1RegistrationId: 'reg-1',
      participant2RegistrationId: 'reg-2',
      participant1Name: 'Team One',
      participant2Name: 'Team Two',
      ...props,
    },
    global: { plugins: [vuetify], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  return wrapper
}

const names = (w: VueWrapper) => w.findAll('[data-testid="lineup-player-name"]').map((n) => n.text())

describe('LineupPanel — player names', () => {
  it('shows the display name from the lineup and links to the player profile', async () => {
    apiGet.mockResolvedValueOnce({
      data: { data: [lineup('reg-1', [{ player_id: P1, display_name: 'Jiffz', avatar_url: 'https://x/a.png' }])] },
    })
    const w = await mountPanel()

    expect(names(w)).toEqual(['Jiffz'])
    expect(w.text()).not.toContain(P1)
    const link = w.findComponent(RouterLinkStub)
    expect(link.props('to')).toEqual({ name: 'player-detail', params: { id: P1 } })
    // No roster lookup needed when the API names everyone.
    expect(apiGet).toHaveBeenCalledTimes(1)
  })

  it('falls back to the team roster when the API row has no name', async () => {
    apiGet.mockImplementation(async (path: string, opts: { params: { path: Record<string, string> } }) => {
      if (path.includes('/lineups')) {
        return { data: { data: [lineup('reg-1', [{ player_id: P1 }]), lineup('reg-2', [{ player_id: P2 }])] } }
      }
      const season = opts.params.path.team_season_id
      return {
        data: {
          data:
            season === 'ts-1'
              ? [{ player_id: P1, display_name: 'Big G', avatar_url: null }]
              : [{ player_id: P2, display_name: 'Kam', avatar_url: null }],
        },
      }
    })
    const w = await mountPanel({ participant1TeamSeasonId: 'ts-1', participant2TeamSeasonId: 'ts-2' })

    expect(names(w).sort()).toEqual(['Big G', 'Kam'])
    expect(w.text()).not.toContain(P1)
  })

  it('names the player of an individual registration by the registration', async () => {
    apiGet.mockResolvedValueOnce({ data: { data: [lineup('reg-1', [{ player_id: P1 }])] } })
    const w = await mountPanel({ participant1PlayerId: P1 })

    expect(names(w)).toEqual(['Team One'])
  })

  it('never prints the raw id as a name when nothing knows the player', async () => {
    apiGet.mockResolvedValueOnce({ data: { data: [lineup('reg-1', [{ player_id: P1 }])] } })
    const w = await mountPanel()

    expect(names(w)).toEqual(['Unknown player'])
    expect(w.text()).not.toContain(P1)
    expect(w.find('[data-testid="lineup-player-name"]').attributes('title')).toBe(P1)
  })
})
