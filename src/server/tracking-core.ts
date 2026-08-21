import type { Order, OrderStatus, TrackingUpdate } from '../shared/types'
import { CARRIER_LABELS, carrierLabel, detectCarrier, type CarrierId } from '../shared/carrier'
import { refreshOrderVia17Track, trackingPageUrl17Track } from './tracking-api'

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'

export { detectCarrier, carrierLabel, CARRIER_LABELS }

const STATUS_RANK: Record<OrderStatus, number> = {
  cancelled: 0,
  processing: 1,
  shipped: 2,
  delivered: 3,
  received: 4
}

export function trackingPageUrl(tracking: string, _carrier = detectCarrier(tracking)): string {
  const number = tracking.trim()
  if (!number) return 'https://t.17track.net/en'
  return trackingPageUrl17Track(number)
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

function parseStatus(text: string): OrderStatus | undefined {
  const hay = text.replace(/\s+/g, ' ')
  if (/\b(order (has been )?cancell?ed|cancell?ed|voided|refunded|returned to sender|undeliverable)\b/i.test(hay)) {
    return 'cancelled'
  }
  if (/\b(delivered|delivery complete|left at|package was delivered|picked up by the customer)\b/i.test(hay)) {
    return 'delivered'
  }
  if (/\b(out for delivery|in transit|on the way|shipped|departed|arrived at|picked up)\b/i.test(hay)) {
    return 'shipped'
  }
  if (/\b(processing|preparing|label created|confirmed|pending|order placed)\b/i.test(hay)) {
    return 'processing'
  }
  return undefined
}

function parseLocation(text: string): string | undefined {
  const cityState = text.match(/\b([A-Z][a-zA-Z]+(?:[ .'-][A-Z][a-zA-Z]+)*),\s*([A-Z]{2})(?:\s+\d{5})?\b/)
  if (cityState) return `${cityState[1]}, ${cityState[2]}`
  return undefined
}

function mergeStatus(current: OrderStatus, incoming?: OrderStatus): OrderStatus {
  if (!incoming) return current
  if (current === 'received') return current
  if (incoming === 'cancelled' && current !== 'delivered' && current !== 'received') return 'cancelled'
  if (STATUS_RANK[incoming] > STATUS_RANK[current] && incoming !== 'cancelled') return incoming
  if (incoming === 'shipped' && current === 'processing') return 'shipped'
  if (incoming === 'delivered' && (current === 'processing' || current === 'shipped')) return 'delivered'
  return current
}

export type TrackingTransport = {
  fetchText: (url: string) => Promise<string>
  geocode: (query: string) => Promise<{ lat: number; lng: number } | undefined>
}

async function refreshFromConfirmationUrl(
  order: Order,
  transport: TrackingTransport
): Promise<TrackingUpdate | undefined> {
  if (!order.confirmationUrl.trim() || !isHttpUrl(order.confirmationUrl)) return undefined
  const raw = await transport.fetchText(order.confirmationUrl.trim())
  if (!raw.trim()) return undefined
  const text = raw.replace(/<[^>]+>/g, ' ')
  const status = parseStatus(text)
  const locationLabel = parseLocation(text)
  let lat: number | null = null
  let lng: number | null = null
  if (locationLabel) {
    const geo = await transport.geocode(locationLabel)
    if (geo) {
      lat = geo.lat
      lng = geo.lng
    }
  }
  const nextStatus = mergeStatus(order.status, status)
  if (!status && !locationLabel) return undefined
  return {
    status: nextStatus !== order.status ? nextStatus : status ? nextStatus : undefined,
    locationLabel,
    lat,
    lng,
    detail: status
      ? `Confirmation page — ${nextStatus}${locationLabel ? ` · ${locationLabel}` : ''}`
      : `Confirmation page — ${locationLabel}`
  }
}

export async function refreshOrderTracking(
  order: Order,
  transport: TrackingTransport
): Promise<TrackingUpdate> {
  if (!order.trackingNumber.trim() && !order.confirmationUrl.trim()) {
    return { detail: 'Add a tracking number or confirmation page URL.' }
  }

  const carrier = (order.carrier as CarrierId) || detectCarrier(order.trackingNumber)

  if (order.trackingNumber.trim()) {
    try {
      const update = await refreshOrderVia17Track(order, transport.geocode)
      if (update.status || update.locationLabel) return update
      if (order.confirmationUrl.trim()) {
        const fallback = await refreshFromConfirmationUrl(order, transport)
        if (fallback) return fallback
      }
      return update
    } catch (error) {
      const message = error instanceof Error ? error.message : '17TRACK lookup failed'
      if (order.confirmationUrl.trim()) {
        const fallback = await refreshFromConfirmationUrl(order, transport)
        if (fallback) return fallback
      }
      return { carrier, detail: message }
    }
  }

  const fallback = await refreshFromConfirmationUrl(order, transport)
  return (
    fallback || {
      carrier,
      detail: 'Could not read the confirmation page.'
    }
  )
}
