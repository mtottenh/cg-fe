import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const apiPost = vi.fn()
const setAuthToken = vi.fn()

vi.mock('@/api', () => ({
  api: {
    GET: vi.fn(),
    POST: (...args: unknown[]) => apiPost(...args),
  },
  setAuthToken: (...args: unknown[]) => setAuthToken(...args),
  getAuthToken: vi.fn(),
  ApiError: class ApiError extends Error {
    status: number
    detail: string
    constructor(status: number, detail: string) {
      super(detail)
      this.status = status
      this.detail = detail
    }
  },
}))

import { useAuthStore } from '../auth'
import { announceRefresh, resetTabSyncForTests } from '@/utils/authTabSync'

const storage: Record<string, string> = {}
const localStorageMock = {
  getItem: vi.fn((key: string) => storage[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    storage[key] = value
  }),
  removeItem: vi.fn((key: string) => {
    delete storage[key]
  }),
  clear: vi.fn(() => {
    for (const k of Object.keys(storage)) delete storage[k]
  }),
}
Object.defineProperty(window, 'localStorage', { value: localStorageMock })

const SUPERSEDED = {
  type: 'https://api.gaming-portal.com/problems/refresh-superseded',
  status: 409,
  detail: 'Another tab refreshed this session',
}

function ok(access: string) {
  return { data: { data: { access_token: access, refresh_token: 'r' } }, response: { status: 200 } }
}
function superseded() {
  return { error: SUPERSEDED, response: { status: 409 } }
}

function freshStore(tokenInStorage: string | null) {
  if (tokenInStorage) storage.token = tokenInStorage
  setActivePinia(createPinia())
  return useAuthStore()
}

describe('auth refresh across tabs', () => {
  beforeEach(() => {
    localStorageMock.clear()
    vi.clearAllMocks()
    resetTabSyncForTests()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('refreshes normally and records the refresh for other tabs', async () => {
    const store = freshStore('old')
    apiPost.mockResolvedValueOnce(ok('new'))

    await expect(store.refreshAccessToken()).resolves.toBe(true)

    expect(store.token).toBe('new')
    expect(storage.token).toBe('new')
    expect(Number(storage.token_refreshed_at)).toBeGreaterThan(0)
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('reuses a token another tab refreshed moments ago instead of refreshing', async () => {
    const store = freshStore('old')
    // The other tab wrote its token and the timestamp.
    storage.token = 'from-other-tab'
    storage.token_refreshed_at = String(Date.now())

    await expect(store.refreshAccessToken()).resolves.toBe(true)

    expect(apiPost).not.toHaveBeenCalled()
    expect(store.token).toBe('from-other-tab')
    expect(setAuthToken).toHaveBeenLastCalledWith('from-other-tab')
  })

  it('ignores a stale refresh timestamp from another tab', async () => {
    const store = freshStore('old')
    storage.token = 'from-other-tab'
    storage.token_refreshed_at = String(Date.now() - 60_000)
    apiPost.mockResolvedValueOnce(ok('new'))

    await store.refreshAccessToken()

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(store.token).toBe('new')
  })

  it('on a superseded refresh, adopts the winning tab\'s token', async () => {
    vi.useFakeTimers()
    const store = freshStore('old')
    apiPost.mockImplementationOnce(async () => {
      // The winning tab writes its token while this request is in flight.
      storage.token = 'winner'
      return superseded()
    })

    const pending = store.refreshAccessToken()
    await vi.advanceTimersByTimeAsync(300)

    await expect(pending).resolves.toBe(true)
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(store.token).toBe('winner')
  })

  it('on a superseded refresh with no new token, retries the refresh once', async () => {
    vi.useFakeTimers()
    const store = freshStore('old')
    apiPost.mockResolvedValueOnce(superseded()).mockResolvedValueOnce(ok('second-try'))

    const pending = store.refreshAccessToken()
    await vi.advanceTimersByTimeAsync(300)

    await expect(pending).resolves.toBe(true)
    expect(apiPost).toHaveBeenCalledTimes(2)
    expect(store.token).toBe('second-try')
  })

  it('gives up after one retry when the refresh keeps being superseded', async () => {
    vi.useFakeTimers()
    const store = freshStore('old')
    apiPost.mockResolvedValue(superseded())

    const pending = store.refreshAccessToken()
    await vi.advanceTimersByTimeAsync(1_000)

    await expect(pending).resolves.toBe(false)
    expect(apiPost).toHaveBeenCalledTimes(2)
  })

  it('does not treat a 409 of another kind as superseded', async () => {
    const store = freshStore('old')
    apiPost.mockResolvedValueOnce({ error: { type: 'x/conflict', status: 409 }, response: { status: 409 } })

    await expect(store.refreshAccessToken()).resolves.toBe(false)
    expect(apiPost).toHaveBeenCalledTimes(1)
  })

  it('still marks a 401 as a definitive rejection', async () => {
    const store = freshStore('old')
    apiPost.mockResolvedValueOnce({ error: { status: 401 }, response: { status: 401 } })

    await expect(store.refreshAccessToken()).resolves.toBe(false)
    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(store.refreshToken).toBeNull()
  })

  it('adopts a token another tab publishes through the storage event', () => {
    const store = freshStore('old')
    window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: 'published' }))
    expect(store.token).toBe('published')
  })

  it('ignores storage events for other keys and for a cleared token', () => {
    const store = freshStore('old')
    window.dispatchEvent(new StorageEvent('storage', { key: 'player_id', newValue: 'x' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'token', newValue: null }))
    expect(store.token).toBe('old')
  })

  it('adopts a token another tab broadcasts', async () => {
    if (typeof BroadcastChannel !== 'function') return
    const store = freshStore('old')
    const sender = new BroadcastChannel('portal-auth')
    sender.postMessage({ type: 'token', token: 'broadcast' })
    sender.close()
    await vi.waitFor(() => expect(store.token).toBe('broadcast'))
  })

  it('announces its own refresh without adopting it twice', () => {
    const store = freshStore('old')
    announceRefresh('old')
    expect(store.token).toBe('old')
  })
})
