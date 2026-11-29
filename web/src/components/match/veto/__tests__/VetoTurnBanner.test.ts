import { describe, it, expect, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import VetoTurnBanner from '@/components/match/veto/VetoTurnBanner.vue'

const vuetify = createVuetify({ components, directives })

let wrapper: VueWrapper | null = null
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

function mountBanner(props: Partial<{
  timeRemaining: number
  totalSeconds: number | null
  actingTeamName: string | null
  actionVerb: string
  isMyTurn: boolean
}> = {}) {
  wrapper = mount(VetoTurnBanner, {
    props: {
      timeRemaining: 272,
      totalSeconds: 300,
      actingTeamName: 'Cloud 7',
      actionVerb: 'ban',
      isMyTurn: false,
      ...props,
    },
    global: { plugins: [vuetify] },
  })
  return wrapper
}

const find = (w: VueWrapper, id: string) => w.find(`[data-testid="${id}"]`)

describe('VetoTurnBanner', () => {
  it('names the team on the clock and shows a large mm:ss countdown to viewers who are not choosing', () => {
    const w = mountBanner()
    expect(find(w, 'veto-turn-team').text()).toBe('Cloud 7 to ban')
    expect(find(w, 'veto-turn-clock').text()).toBe('4:32')
    expect(find(w, 'veto-turn-clock').attributes('aria-label')).toBe('4:32 left')
    expect(w.text()).toContain('5 minutes per ban/pick')
  })

  it('works for a spectator with no team at all (nothing depends on the viewer)', () => {
    const w = mountBanner({ isMyTurn: false, actingTeamName: 'Ultimate Crew: Reloaded', actionVerb: 'pick' })
    expect(find(w, 'veto-turn-team').text()).toBe('Ultimate Crew: Reloaded to pick')
  })

  it('tells the captain on the clock it is their turn', () => {
    const w = mountBanner({ isMyTurn: true, actionVerb: 'pick' })
    expect(find(w, 'veto-turn-team').text()).toBe('Your turn to pick')
  })

  it('drains the bar with the clock', () => {
    const w = mountBanner({ timeRemaining: 150, totalSeconds: 300 })
    const bar = find(w, 'veto-turn-bar')
    expect(bar.attributes('aria-valuenow')).toBe('50')
  })

  it.each([
    [272, 'normal'],
    [60, 'warning'],
    [10, 'danger'],
  ])('at %ss the banner is %s', (seconds, tone) => {
    const w = mountBanner({ timeRemaining: seconds })
    expect(find(w, 'veto-turn-banner').classes()).toContain(`veto-turn-banner--${tone}`)
  })

  it("shows Time's up at zero, while the server makes the automatic choice", () => {
    const w = mountBanner({ timeRemaining: 0 })
    expect(find(w, 'veto-turn-clock').exists()).toBe(false)
    expect(find(w, 'veto-times-up').text()).toContain("Time's up")
  })

  it('announces to screen readers at 60, 30 and 10 seconds only', async () => {
    const w = mountBanner({ timeRemaining: 62 })
    const announcer = () => find(w, 'veto-turn-announcer').text()
    expect(find(w, 'veto-turn-announcer').attributes('aria-live')).toBe('polite')
    expect(announcer()).toBe('')
    await w.setProps({ timeRemaining: 61 })
    expect(announcer()).toBe('')
    await w.setProps({ timeRemaining: 60 })
    expect(announcer()).toBe('60 seconds left for Cloud 7 to ban.')
    await w.setProps({ timeRemaining: 45 })
    expect(announcer()).toBe('60 seconds left for Cloud 7 to ban.')
    await w.setProps({ timeRemaining: 30 })
    expect(announcer()).toBe('30 seconds left for Cloud 7 to ban.')
    await w.setProps({ timeRemaining: 10 })
    await flushPromises()
    expect(announcer()).toBe('10 seconds left for Cloud 7 to ban.')
  })
})
