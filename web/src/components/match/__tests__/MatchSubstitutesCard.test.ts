import { describe, it, expect, afterEach, vi, type Mock } from 'vitest'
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
import MatchSubstitutesCard from '@/components/match/MatchSubstitutesCard.vue'

/**
 * The match page's substitutes card: who was added (by name), whether it is
 * on the server yet, an "Add a substitute" button for captains only, and
 * approve/reject for organisers.
 */

const mockGet = api.GET as unknown as Mock
const mockPost = api.POST as unknown as Mock
const vuetify = createVuetify({ components, directives })

function sub(extra: Record<string, unknown>) {
  return {
    id: 'sub-1',
    match_id: 'match-1',
    registration_id: 'reg-a',
    participant_name: 'Nova',
    kind: 'add',
    source: 'captain',
    player_in_id: 'p-kongu',
    player_in_name: 'Kongu',
    player_out_id: null,
    player_out_name: null,
    from_game_number: 1,
    status: 'applied',
    requested_by: 'u-cap',
    requested_by_name: 'Captain',
    warnings: [],
    attempts: 0,
    player_in_on_server: true,
    created_at: '2026-12-06T20:00:00Z',
    ...extra,
  }
}

function ok(data: unknown) {
  return Promise.resolve({ data: { data, meta: {} }, error: undefined, response: { status: 200 } })
}

let wrapper: VueWrapper | null = null
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
  mockGet.mockReset()
  mockPost.mockReset()
})

async function mountCard(subs: unknown[], props: Record<string, unknown>) {
  mockGet.mockImplementation((path: string) =>
    path === '/v1/matches/{match_id}/substitutions' ? ok(subs) : ok([]),
  )
  wrapper = mount(MatchSubstitutesCard, {
    attachTo: document.body,
    global: { plugins: [createPinia(), vuetify] },
    props: { matchId: 'match-1', canAdd: false, ...props },
  })
  await flushPromises()
  return wrapper
}

describe('MatchSubstitutesCard', () => {
  it('names the players in each substitution', async () => {
    const w = await mountCard(
      [
        sub({}),
        sub({
          id: 'sub-2',
          kind: 'swap',
          player_out_id: 'p-wayneo',
          player_out_name: 'Wayneo',
          status: 'applying',
          warnings: ['3 substitutes for a 5-player lineup'],
        }),
      ],
      { canAdd: false, registrationId: 'reg-a' },
    )
    const rows = w.findAll('[data-testid="substitution-summary"]').map((r) => r.text())
    expect(rows).toEqual(['Kongu added', 'Kongu in for Wayneo'])
    expect(w.text()).toContain('Removal at round end')
    expect(w.text()).toContain('3 substitutes')
  })

  it('offers "Add a substitute" to captains only and hints everyone else', async () => {
    let w = await mountCard([], { canAdd: false, registrationId: 'reg-a' })
    expect(w.find('[data-testid="add-substitute"]').exists()).toBe(false)
    expect(w.find('[data-testid="substitutes-hint"]').text()).toContain('Your captain adds you here')
    w.unmount()
    w = await mountCard([], { canAdd: true, registrationId: 'reg-a' })
    expect(w.find('[data-testid="add-substitute"]').text()).toContain('Add a substitute')
    expect(w.find('[data-testid="substitutes-hint"]').exists()).toBe(false)
  })

  it('hides adding once the match is over', async () => {
    const w = await mountCard([sub({})], { canAdd: true, closed: true })
    expect(w.find('[data-testid="add-substitute"]').exists()).toBe(false)
  })

  it('lets an organiser approve a request waiting for approval', async () => {
    mockPost.mockImplementation(() => ok(sub({})))
    const w = await mountCard([sub({ status: 'awaiting_approval', player_in_on_server: false })], {
      canAdd: true,
      admin: true,
    })
    expect(w.find('[data-testid="add-substitute"]').text()).toContain('Add player to match')
    await w.find('[data-testid="substitution-approve"]').trigger('click')
    await flushPromises()
    expect(mockPost).toHaveBeenCalledWith(
      '/v1/matches/{match_id}/substitutions/{substitution_id}/approve',
      { params: { path: { match_id: 'match-1', substitution_id: 'sub-1' } } },
    )
  })

  it('does not offer cancel once the player is on the server', async () => {
    const w = await mountCard([sub({ status: 'applying', player_in_on_server: true })], {
      canAdd: true,
      userId: 'u-cap',
    })
    expect(w.find('[data-testid="substitution-cancel"]').exists()).toBe(false)
  })
})
