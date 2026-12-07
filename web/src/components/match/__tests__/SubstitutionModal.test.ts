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
import SubstitutionModal from '@/components/match/SubstitutionModal.vue'

/**
 * The captain's "add a substitute" dialog: adding (nobody removed) is the
 * default, the picker searches every registered player and greys out the
 * ones the API would refuse, and an admin picks the side and may override.
 */

const mockGet = api.GET as unknown as Mock
const mockPost = api.POST as unknown as Mock
const vuetify = createVuetify({ components, directives })

const MATCH_ID = 'match-1'
const REG_A = 'reg-a'

const options = [
  {
    registration_id: REG_A,
    participant_name: 'Nova',
    active: [{ player_id: 'p-wayneo', display_name: 'Wayneo', has_steam: true }],
    bench: [],
  },
  {
    registration_id: 'reg-b',
    participant_name: 'Ultimate Crew',
    active: [{ player_id: 'p-b1', display_name: 'Bravo', has_steam: true }],
    bench: [],
  },
]

const candidates = [
  { player_id: 'p-kongu', display_name: 'Kongu', has_steam: true, rostered: false, blocked: null },
  {
    player_id: 'p-rival',
    display_name: 'Kongu2',
    has_steam: true,
    rostered: false,
    blocked: "Kongu2 is on Ultimate Crew's roster and cannot play against them",
  },
]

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

function routeGets() {
  mockGet.mockImplementation((path: string) => {
    if (path.endsWith('/options')) return ok(options)
    if (path.endsWith('/candidates')) return ok(candidates)
    if (path === '/v1/matches/{match_id}/substitutions') return ok([])
    return ok(null)
  })
}

async function mountModal(props: Record<string, unknown> = { registrationId: REG_A }) {
  routeGets()
  wrapper = mount(SubstitutionModal, {
    attachTo: document.body,
    global: { plugins: [createPinia(), vuetify] },
    props: { modelValue: true, matchId: MATCH_ID, ...props },
  })
  await flushPromises()
  return wrapper
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

async function pickIncoming(w: VueWrapper, id: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (w.vm as any).runSearch('Kon')
  await flushPromises()
  w.findComponent({ name: 'VAutocomplete' }).vm.$emit('update:modelValue', id)
  await flushPromises()
}

describe('SubstitutionModal', () => {
  it('adds by default and says nobody is removed', async () => {
    await mountModal()
    expect(byTestId('substitution-explainer')!.textContent).toContain('nobody is removed')
    expect(byTestId('substitution-out')).toBeNull()
    expect(byTestId('substitution-side')).toBeNull()
  })

  it('searches registered players for the side and greys out blocked ones', async () => {
    const w = await mountModal()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (w.vm as any).runSearch('Kon')
    await flushPromises()
    const call = mockGet.mock.calls.find((c) => String(c[0]).endsWith('/candidates'))!
    expect(call[1].params.query).toEqual({ registration_id: REG_A, q: 'Kon' })
    const items = w.findComponent({ name: 'VAutocomplete' }).props('items') as Array<{
      value: string
      subtitle: string
      props: { disabled: boolean }
    }>
    expect(items.find((i) => i.value === 'p-kongu')!.props.disabled).toBe(false)
    const rival = items.find((i) => i.value === 'p-rival')!
    expect(rival.props.disabled).toBe(true)
    expect(rival.subtitle).toContain('roster')
  })

  it('posts an add with no outgoing player and closes', async () => {
    mockPost.mockImplementation(() => ok({ id: 'sub-1', status: 'applied' }))
    const w = await mountModal()
    await pickIncoming(w, 'p-kongu')
    byTestId('substitution-submit')!.click()
    await flushPromises()
    expect(mockPost).toHaveBeenCalledWith('/v1/matches/{match_id}/substitutions', {
      params: { path: { match_id: MATCH_ID } },
      body: {
        kind: 'add',
        registration_id: REG_A,
        player_in_id: 'p-kongu',
        player_out_id: null,
        reason: null,
        override_rules: false,
      },
    })
    expect(w.emitted('requested')).toBeTruthy()
    const updates = w.emitted('update:modelValue') ?? []
    expect(updates[updates.length - 1]).toEqual([false])
  })

  it('explains that a swap removes the player at the round end', async () => {
    await mountModal()
    byTestId('mode-swap')!.click()
    await flushPromises()
    expect(byTestId('substitution-explainer')!.textContent).toContain('end of the current round')
    expect(byTestId('substitution-out')).not.toBeNull()
  })

  it('shows the API refusal in the dialog', async () => {
    mockPost.mockImplementation(() =>
      Promise.resolve({
        data: undefined,
        error: { status: 400, title: 'Bad Request', detail: 'Kongu: Player rating (1500) exceeds maximum allowed (1000)' },
        response: { status: 400 },
      }),
    )
    const w = await mountModal()
    await pickIncoming(w, 'p-kongu')
    byTestId('substitution-submit')!.click()
    await flushPromises()
    expect(byTestId('substitution-error')!.textContent).toContain('exceeds maximum')
  })

  it('lets an admin pick the side, give a reason and override', async () => {
    mockPost.mockImplementation(() => ok({ id: 'sub-2', status: 'applied' }))
    const w = await mountModal({ admin: true })
    expect(byTestId('substitution-side')).not.toBeNull()
    expect(byTestId('substitution-reason')).not.toBeNull()
    w.findComponent({ name: 'VSelect' }).vm.$emit('update:modelValue', 'reg-b')
    await flushPromises()
    await pickIncoming(w, 'p-kongu')
    byTestId('substitution-submit')!.click()
    await flushPromises()
    expect(mockPost.mock.calls[0]![1].body.registration_id).toBe('reg-b')
  })

  it('asks an organiser on their own side for the reason the API requires', async () => {
    mockPost.mockImplementation(() => ok({ id: 'sub-3', status: 'applied' }))
    const w = await mountModal({ registrationId: REG_A, reasonRequired: true })
    // Their own side's dialog (no side picker, no override), but a reason.
    expect(byTestId('substitution-side')).toBeNull()
    expect(byTestId('substitution-override')).toBeNull()
    expect(byTestId('substitution-reason')).not.toBeNull()
    await pickIncoming(w, 'p-kongu')
    expect(byTestId('substitution-submit')!.hasAttribute('disabled')).toBe(true)
    w.findAllComponents({ name: 'VTextField' })
      .find((c) => c.attributes('data-testid') === 'substitution-reason')!
      .vm.$emit('update:modelValue', 'late sub agreed by both captains')
    await flushPromises()
    expect(byTestId('substitution-submit')!.hasAttribute('disabled')).toBe(false)
    byTestId('substitution-submit')!.click()
    await flushPromises()
    expect(mockPost.mock.calls[0]![1].body.reason).toBe('late sub agreed by both captains')
    expect(mockPost.mock.calls[0]![1].body.override_rules).toBe(false)
  })
})
