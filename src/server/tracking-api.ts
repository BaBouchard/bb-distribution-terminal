import type { Order, OrderStatus, OrderTrackingDetail, TrackingUpdate } from '../shared/types'
import { detectCarrier } from '../shared/carrier'
import {
  scrape17TrackDetails,
  scrape17TrackNumbers,
  trackingPageUrl17Track,
  type Parsed17Track
} from './tracking-scrape'
import { listOrders } from './database'

type Geocoder = (query: string) => Promise<{ lat: number; lng: number } | undefined>

const STATUS_RANK: Record<OrderStatus, number> = {
  cancelled: 0,
  processing: 1,
  shipped: 2,
  delivered: 3,
  received: 4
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

async function toTrackingUpdate(
  parsed: Parsed17Track,
  order: Order,
  geocode: Geocoder
): Promise<TrackingUpdate> {
  const carrier = order.carrier || detectCarrier(order.trackingNumber)
  let lat = parsed.lat ?? null
  let lng = parsed.lng ?? null
  if (parsed.locationLabel && (lat == null || lng == null || (lat === 0 && lng === 0))) {
    const geo = await geocode(parsed.locationLabel)
    if (geo) {
      lat = geo.lat
      lng = geo.lng
    }
  }
  const nextStatus = mergeStatus(order.status, parsed.status)
  return {
    status: nextStatus !== order.status ? nextStatus : parsed.status ? nextStatus : undefined,
    carrier,
    locationLabel: parsed.locationLabel,
    lat,
    lng,
    detail: parsed.detail
  }
}

export async function refreshOrderVia17Track(order: Order, geocode: Geocoder): Promise<TrackingUpdate> {
  if (!order.trackingNumber.trim()) {
    return { detail: 'Add a tracking number to track via 17TRACK.' }
  }
  const number = order.trackingNumber.trim()
  const scraped = await scrape17TrackNumbers([number])
  const parsed = scraped.get(number)
  if (!parsed) {
    return {
      carrier: detectCarrier(number),
      detail: `17TRACK — no data returned · ${trackingPageUrl17Track(number)}`
    }
  }
  if (!parsed.status && !parsed.locationLabel) return { carrier: detectCarrier(number), detail: parsed.detail }
  return toTrackingUpdate(parsed, order, geocode)
}

export async function refreshOrdersVia17Track(
  orders: Order[],
  geocode: Geocoder
): Promise<Map<number, TrackingUpdate>> {
  const trackable = orders.filter((order) => order.trackingNumber.trim())
  const results = new Map<number, TrackingUpdate>()
  if (!trackable.length) return results

  const numbers = trackable.map((order) => order.trackingNumber.trim())
  const scraped = await scrape17TrackNumbers(numbers)

  for (const order of trackable) {
    const number = order.trackingNumber.trim()
    const parsed = scraped.get(number)
    if (!parsed) {
      results.set(order.id, {
        carrier: detectCarrier(number),
        detail: `17TRACK — no data returned · ${trackingPageUrl17Track(number)}`
      })
      continue
    }
    if (!parsed.status && !parsed.locationLabel) {
      results.set(order.id, { carrier: detectCarrier(number), detail: parsed.detail })
      continue
    }
    results.set(order.id, await toTrackingUpdate(parsed, order, geocode))
  }

  return results
}

export { trackingPageUrl17Track }

export async function getOrderTrackingDetail(orderId: number): Promise<OrderTrackingDetail> {
  const order = listOrders().find((item) => item.id === orderId)
  if (!order) throw new Error('Order not found')

  const base: OrderTrackingDetail = {
    orderId: order.id,
    reference: order.reference,
    supplier: order.supplier,
    vendorOrderNumber: order.vendorOrderNumber,
    status: order.status,
    orderedAt: order.orderedAt,
    eta: order.eta,
    freightCost: order.freightCost,
    confirmationUrl: order.confirmationUrl,
    lastLocation: order.lastLocation,
    lastCheckedAt: order.lastCheckedAt,
    tracking: null
  }

  const number = order.trackingNumber.trim()
  if (!number) return base

  const details = await scrape17TrackDetails([number])
  base.tracking = details.get(number) || {
    trackingNumber: number,
    carrier: order.carrier || detectCarrier(number),
    serviceType: '',
    status: order.status,
    subStatus: '',
    locationLabel: order.lastLocation,
    estimatedDelivery: '',
    shipperLocation: '',
    recipientLocation: '',
    daysInTransit: null,
    trackingUrl: trackingPageUrl17Track(number),
    events: [],
    milestones: [],
    providers: [],
    message: 'Could not load tracking history'
  }

  return base
}
