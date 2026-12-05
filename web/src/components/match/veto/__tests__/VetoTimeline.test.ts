import { describe, it, expect, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import VetoTimeline from '@/components/match/veto/VetoTimeline.vue'
import type { VetoActionResponse, MapStatusResponse } from '@/stores/veto'

const vuetify = createVuetify({ components, directives })

const CLOUD7 = 'reg-cloud7'
const TAKES100 = 'reg-takes100'

let wrapper: VueWrapper | null = null
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

let nextId = 0
function action(overrides: Partial<VetoActionResponse>): VetoActionResponse {
  nextId += 1
  return {
    id: `act-${nextId}`,
    session_id: 'sess-1',
    action_number: nextId,
    action_type: 'pick',
    map_id: 'map-nuke',
    performed_at: '2026-12-01T20:00:00Z',
    performed_by_registration_id: CLOUD7,
    was_auto_action: false,
    ...overrides,
  } as VetoActionResponse
}

const maps: MapStatusResponse[] = [
  { map_id: 'map-nuke', map_name: 'de_nuke', status: 'picked' },
  { map_id: 'map-ancient', map_name: 'de_ancient', status: 'picked' },
  { map_id: 'map-mirage', map_name: 'de_mirage', status: 'decider' },
]

function mountTimeline(actions: VetoActionResponse[], sideSelectionMode = 'picker_choice') {
  wrapper = mount(VetoTimeline, {
    props: {
      sideSelectionMode,
      actions,
      maps,
      participant1RegistrationId: CLOUD7,
      participant1Name: 'Cloud 7',
      participant2RegistrationId: TAKES100,
      participant2Name: 'Takes 100 to kill',
    },
    global: { plugins: [vuetify] },
  })
  return wrapper
}

const sideLines = (w: VueWrapper) =>
  w.findAll('[data-testid="veto-timeline-side"]').map(el => el.text())

describe('VetoTimeline side labels', () => {
  it('credits the side to the team that chose it and says where the picker starts', () => {
    // Real match 01a1fdca…: Cloud 7 picked de_nuke, Takes 100 to kill chose CT.
    const w = mountTimeline([
      action({ map_id: 'map-nuke', side_selection: 'ct', side_selected_by_registration_id: TAKES100 }),
      action({
        map_id: 'map-ancient',
        performed_by_registration_id: TAKES100,
        side_selection: 't',
        side_selected_by_registration_id: CLOUD7,
      }),
    ])
    const rows = w.findAll('[data-testid="veto-timeline-row"]').map(el => el.text())
    expect(rows[0]).toContain('Cloud 7 picked de_nuke')
    // The old chip ("CT" beside the picker's name) must be gone from the row.
    expect(rows[0]).not.toMatch(/\bCT\b/)
    expect(sideLines(w)).toEqual([
      'Takes 100 to kill chose CT (Cloud 7 start T)',
      'Cloud 7 chose T (Takes 100 to kill start CT)',
    ])
  })

  it('does not guess when the chooser is missing or the side is unrecognised', () => {
    const w = mountTimeline([
      action({ side_selection: 'CT', side_selected_by_registration_id: null }),
      action({ side_selection: 'random', side_selected_by_registration_id: TAKES100 }),
      action({ side_selection: 't', side_selected_by_registration_id: 'reg-someone-else' }),
    ])
    expect(sideLines(w)).toEqual([
      'Starting side CT (chooser not recorded)',
      'Side: random',
      'Unknown chose T',
    ])
  })

  it('says a coin_flip side was random rather than chosen', () => {
    const w = mountTimeline(
      [action({ side_selection: 'ct', side_selected_by_registration_id: CLOUD7 })],
      'coin_flip',
    )
    expect(sideLines(w)).toEqual(['Coin flip: Cloud 7 start CT (Takes 100 to kill start T)'])
  })

  it('shows nothing for a pick still awaiting a side and notes the knife round on a decider', () => {
    const w = mountTimeline([
      action({ map_id: 'map-nuke' }),
      action({ action_type: 'ban', map_id: 'map-ancient' }),
      action({ action_type: 'decider', map_id: 'map-mirage', performed_by_registration_id: null }),
    ])
    expect(sideLines(w)).toEqual(['Sides decided by knife round'])
  })
})
