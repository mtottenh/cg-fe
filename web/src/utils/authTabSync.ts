/**
 * Keeps every open tab on the same access token.
 *
 * The refresh token is an httpOnly cookie shared by all tabs, and the server
 * rotates it on every use. Two tabs refreshing at the same moment used to
 * look like a stolen token and logged the user out everywhere. Now a tab that
 * refreshes announces the new access token, the others adopt it instead of
 * refreshing themselves, and a tab that loses the race anyway (the server
 * answers 409 "refresh superseded") picks up the winner's token.
 *
 * Only the short-lived access token travels between tabs; the refresh token
 * never leaves the cookie.
 */

const TOKEN_KEY = 'token'
const REFRESHED_AT_KEY = 'token_refreshed_at'
const CHANNEL_NAME = 'portal-auth'

/** How recent another tab's refresh must be for this tab to reuse it. */
export const RECENT_REFRESH_MS = 5_000

interface TokenMessage {
  type: 'token'
  token: string
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage blocked: tabs fall back to the server's 409 handling.
  }
}

let channel: BroadcastChannel | null | undefined

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel
  channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL_NAME) : null
  // Node (tests, SSR tooling) keeps the process alive for an open channel.
  ;(channel as unknown as { unref?: () => void } | null)?.unref?.()
  return channel
}

/** The access token as last written by any tab. */
export function storedToken(): string | null {
  return readStorage(TOKEN_KEY)
}

/**
 * A token another tab refreshed within the last few seconds, when it differs
 * from the one this tab holds; null otherwise.
 */
export function recentTokenFromOtherTab(current: string | null, now = Date.now()): string | null {
  const at = Number(readStorage(REFRESHED_AT_KEY))
  if (!Number.isFinite(at) || at <= 0 || now - at > RECENT_REFRESH_MS) return null
  const stored = storedToken()
  return stored && stored !== current ? stored : null
}

/** Record and announce a refresh this tab just completed. */
export function announceRefresh(token: string, now = Date.now()): void {
  writeStorage(REFRESHED_AT_KEY, String(now))
  try {
    getChannel()?.postMessage({ type: 'token', token } satisfies TokenMessage)
  } catch {
    // A closed channel only costs the other tabs an extra refresh.
  }
}

/**
 * Call `adopt` whenever another tab publishes a new access token (broadcast
 * or the `storage` event). Returns a function that stops listening.
 */
export function listenForTokens(adopt: (token: string) => void): () => void {
  const onMessage = (event: MessageEvent<unknown>) => {
    const data = event.data as Partial<TokenMessage> | null
    if (data?.type === 'token' && typeof data.token === 'string' && data.token) {
      adopt(data.token)
    }
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === TOKEN_KEY && event.newValue) adopt(event.newValue)
  }

  const ch = getChannel()
  ch?.addEventListener('message', onMessage)
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    ch?.removeEventListener('message', onMessage)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

/** Test hook: forget the cached channel so a test can install its own stub. */
export function resetTabSyncForTests(): void {
  try {
    channel?.close()
  } catch {
    // ignore
  }
  channel = undefined
}
