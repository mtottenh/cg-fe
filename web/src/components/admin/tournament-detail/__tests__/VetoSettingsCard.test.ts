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
import VetoSettingsCard from '@/components/admin/tournament-detail/VetoSettingsCard.vue'
import { SnackbarKey, createSnackbar } from '@/composables/useSnackbar'

/** `settings.veto_turn_seconds`: the time each ban or pick gets. */

const mockPatch = api.PATCH as unknown as Mock
const vuetify = createVuetify({ components, directives })

let wrapper: VueWrapper | null = null
afterEach(() => {
  if (wrapper) wrapper.unmount()
  wrapper = null
  document.body.innerHTML = ''
  mockPatch.mockReset()
})

function mountCard(settings: unknown) {
  const tournament = { id: 'tour-1', name: 'Cup', slug: 'cup', status: 'in_progress', settings }
  wrapper = mount(VetoSettingsCard, {
    global: {
      plugins: [createPinia(), vuetify],
      provide: { [SnackbarKey as symbol]: createSnackbar() },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    props: { tournament: tournament as any },
  })
  return wrapper
}

const input = (w: VueWrapper) => w.find('[data-testid="veto-turn-seconds"] input')
const save = (w: VueWrapper) => w.find('[data-testid="veto-settings-save"]')
const saved = { data: { data: { id: 'tour-1', name: 'Cup', slug: 'cup', status: 'in_progress', settings: {} } } }

describe('VetoSettingsCard', () => {
  it('shows a blank field (the 5-minute default) and nothing to save on an untouched tournament', () => {
    const w = mountCard({ side_selection_mode: 'picker_choice' })
    expect((input(w).element as HTMLInputElement).value).toBe('')
    expect(save(w).attributes('disabled')).toBeDefined()
  })

  it('saves a settings-only PATCH that keeps every other key', async () => {
    const stored = { side_selection_mode: 'picker_choice', game_server: { enabled: true } }
    const w = mountCard(stored)
    mockPatch.mockResolvedValue(saved)
    await input(w).setValue('240')
    await save(w).trigger('click')
    await flushPromises()
    expect(mockPatch).toHaveBeenCalledWith('/v1/tournaments/{tournament_id}', {
      params: { path: { tournament_id: 'tour-1' } },
      body: { settings: { ...stored, veto_turn_seconds: 240 } },
    })
  })

  it('clearing the field removes the key so the default applies again', async () => {
    const w = mountCard({ veto_turn_seconds: 120, game_server: { enabled: true } })
    expect((input(w).element as HTMLInputElement).value).toBe('120')
    mockPatch.mockResolvedValue(saved)
    await input(w).setValue('')
    await save(w).trigger('click')
    await flushPromises()
    expect(mockPatch.mock.calls[0]![1].body).toEqual({ settings: { game_server: { enabled: true } } })
  })

  it.each(['10', '1200', '90.5'])('refuses %s seconds and will not save it', async (value) => {
    const w = mountCard({})
    await input(w).setValue(value)
    expect(w.text()).toContain('Enter a whole number of seconds from 30 to 900')
    expect(save(w).attributes('disabled')).toBeDefined()
  })
})
