import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'

const apiGet = vi.fn()
let token: string | null = 'token'
vi.mock('@/api', () => {
  class ApiError extends Error {
    status: number
    detail: string
    constructor(status: number, detail: string) {
      super(detail)
      this.status = status
      this.detail = detail
    }
  }
  return {
    api: { GET: (...args: unknown[]) => apiGet(...args) },
    getAuthToken: () => token,
    ApiError,
  }
})

const snackbarShow = vi.fn()
vi.mock('@/composables/useSnackbar', () => ({
  useSnackbar: () => ({ show: snackbarShow, success: vi.fn(), error: vi.fn() }),
}))

import MatchDemosCard from '@/components/match/MatchDemosCard.vue'

const vuetify = createVuetify({ components, directives })

function demo(id: string, game: number | null, fileName: string, extra: Record<string, unknown> = {}) {
  return {
    link: { id: `link-${id}`, demo_id: id, match_id: 'm1', game_number: game, link_type: 'auto_matched' },
    demo: {
      id,
      file_name: fileName,
      file_size_bytes: 172_554_479,
      status: 'ready',
      category: 'uncategorized',
      is_hidden: false,
      ...extra,
    },
  }
}

const DEMOS = [
  demo('d3', 3, '2026-11-26_21-38-16_2_de_cache_A_vs_B.dem'),
  demo('d1', 1, '2026-11-26_20-25-32_2_de_inferno_A_vs_B.dem', { status: 'pending' }),
  demo('d2', 2, '2026-11-26_21-07-46_2_de_nuke_A_vs_B.dem'),
]

let wrapper: VueWrapper | null = null
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})
beforeEach(() => {
  setActivePinia(createPinia())
  apiGet.mockReset()
  snackbarShow.mockReset()
  token = 'token'
})

function routeApi(demos: unknown[], download?: (id: string) => unknown) {
  apiGet.mockImplementation(async (path: string, opts: { params: { path: Record<string, string> } }) => {
    if (path === '/v1/matches/{match_id}/demos') return { data: { data: demos } }
    if (path === '/v1/demos/{id}/download') {
      return download ? download(opts.params.path.id!) : { data: { data: {} } }
    }
    throw new Error(`unexpected ${path}`)
  })
}

async function mountCard(props: Record<string, unknown> = {}) {
  wrapper = mount(MatchDemosCard, {
    props: { matchId: 'm1', matchStatus: 'completed', loggedIn: true, ...props },
    global: { plugins: [vuetify] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

const rowTexts = (w: VueWrapper) => w.findAll('[data-testid="demo-row"]').map((r) => r.text())

describe('MatchDemosCard', () => {
  it('lists one row per map in game order with map name and size', async () => {
    routeApi(DEMOS)
    const w = await mountCard({ mapNames: ['Inferno', 'Nuke'] })

    const rows = rowTexts(w)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain('Map 1 · Inferno')
    expect(rows[1]).toContain('Map 2 · Nuke')
    // No veto name for map 3: taken from the file name.
    expect(rows[2]).toContain('Map 3 · Cache')
    expect(rows[0]).toContain('165 MB')
    expect(w.findAll('[data-testid="demo-processing"]')).toHaveLength(1)
    expect(rows[0]).toContain('Demo processing…')
  })

  it('fetches a fresh download link on every click', async () => {
    let n = 0
    routeApi(DEMOS, (id) => ({ data: { data: { id, file_name: `${id}.dem`, download_url: `https://s3/${id}?sig=${++n}` } } }))
    const clicks: string[] = []
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.href)
    })
    const w = await mountCard()

    const button = () => w.findAll('[data-testid="demo-download"]')[0]!
    await button().trigger('click')
    await flushPromises()
    await button().trigger('click')
    await flushPromises()

    const downloadCalls = apiGet.mock.calls.filter((c) => c[0] === '/v1/demos/{id}/download')
    expect(downloadCalls).toHaveLength(2)
    expect(clicks).toEqual(['https://s3/d1?sig=1', 'https://s3/d1?sig=2'])
    clickSpy.mockRestore()
  })

  it('shows the backend detail when the download is refused', async () => {
    const { ApiError } = await import('@/api')
    routeApi(DEMOS, () => {
      throw new (ApiError as unknown as new (s: number, d: string) => Error)(403, 'Demo is not publicly visible')
    })
    const w = await mountCard()
    await w.findAll('[data-testid="demo-download"]')[0]!.trigger('click')
    await flushPromises()

    expect(snackbarShow).toHaveBeenCalledWith('Demo is not publicly visible', 'error')
  })

  it('tells logged-out viewers to log in, without calling the API', async () => {
    token = null
    routeApi(DEMOS)
    const w = await mountCard({ loggedIn: false })

    expect(w.find('[data-testid="demos-login"]').text()).toBe('Log in to download demos.')
    expect(apiGet).not.toHaveBeenCalled()
  })

  it('is hidden before the match starts', async () => {
    routeApi(DEMOS)
    const w = await mountCard({ matchStatus: 'pick_ban' })
    expect(w.find('[data-testid="match-demos-card"]').exists()).toBe(false)
    expect(apiGet).not.toHaveBeenCalled()
  })

  it('is hidden when the match has no demos', async () => {
    routeApi([])
    const w = await mountCard()
    expect(w.find('[data-testid="match-demos-card"]').exists()).toBe(false)
  })
})
