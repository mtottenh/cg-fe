import type { components } from '@/api/types'
import { formatRelativeTime } from '@/utils/formatters'

type Health = components['schemas']['DiscordDeliveryHealth']

export type HealthTone = 'success' | 'info' | 'warning' | 'error'

export interface HealthSummary {
  tone: HealthTone
  title: string
  detail: string | null
}

/**
 * What the admin card says about a tournament channel's Discord delivery.
 * `null` when there is nothing to add to the rest of the card (no webhook
 * yet, or posting switched off, which the card already explains).
 */
export function describeDeliveryHealth(health: Health | null | undefined): HealthSummary | null {
  if (!health) return null
  const waiting = health.pending_count > 0
    ? `${health.pending_count} ${health.pending_count === 1 ? 'post is' : 'posts are'} waiting to be sent.`
    : null
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(' ') || null
  switch (health.state) {
    case 'paused':
      return {
        tone: 'warning',
        title: 'Discord posting is paused for the whole site.',
        detail: join(
          'An administrator switched delivery off on the server. Posts wait, and are dropped if they get too old.',
          waiting,
        ),
      }
    case 'unreadable':
      return {
        tone: 'error',
        title: 'The saved webhook can no longer be read.',
        detail: 'The server’s encryption key changed since it was saved. Paste the webhook URL again.',
      }
    case 'broken':
      return {
        tone: 'error',
        title: health.broken_reason === 'webhook_unauthorized'
          ? 'Discord no longer accepts this webhook.'
          : 'Discord says this webhook was deleted.',
        detail: join(
          'Nothing is posted until you replace it: in Discord, create a new webhook for the channel and paste its URL here.',
          health.broken_at ? `Stopped ${formatRelativeTime(health.broken_at)}.` : null,
          waiting,
        ),
      }
    case 'rate_limited':
      return {
        tone: 'warning',
        title: 'Discord is rate-limiting this webhook.',
        detail: join(
          `It refused the last ${health.consecutive_rate_limits} posts in a row, so posting backs off for a few minutes at a time.`,
          'Another app posting through the same webhook can cause this.',
          waiting,
        ),
      }
    case 'failing':
      return {
        tone: 'warning',
        title: 'The last post to Discord failed. It will be retried.',
        detail: join(
          health.last_error ?? null,
          health.last_failed_at ? `(${formatRelativeTime(health.last_failed_at)})` : null,
          waiting,
        ),
      }
    case 'idle':
      return { tone: 'info', title: 'Nothing has been posted to Discord yet.', detail: waiting }
    case 'healthy':
      return {
        tone: 'success',
        title: health.last_delivered_at
          ? `Last post delivered ${formatRelativeTime(health.last_delivered_at)}.`
          : 'Posting to Discord works.',
        detail: waiting,
      }
    case 'not_configured':
    case 'off':
    default:
      return null
  }
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: 'Waiting', color: 'info' },
  sending: { label: 'Sending', color: 'info' },
  sent: { label: 'Sent', color: 'success' },
  failed: { label: 'Failed', color: 'error' },
  expired: { label: 'Too late', color: 'warning' },
  skipped: { label: 'Not sent', color: 'grey' },
}

/** Label and chip colour of a delivery status. */
export function deliveryStatusLabel(status: string): { label: string; color: string } {
  return STATUS_LABELS[status] ?? { label: status, color: 'grey' }
}
