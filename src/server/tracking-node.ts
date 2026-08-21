import { applyTrackingUpdate, listTrackableOrders } from './database'
import {
  USER_AGENT,
  carrierLabel,
  detectCarrier,
  refreshOrderTracking as refreshOrderTrackingCore,
  type TrackingTransport
} from './tracking-core'
import { refreshOrdersVia17Track } from './tracking-api'
import type { Order, TrackingUpdate } from '../shared/types'

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/json,text/plain,*/*',
      'Accept-Language': 'en-US,en;q=0.9'
    },
    redirect: 'follow'
  })
  if (!response.ok) return ''
  return response.text()
}

async function geocode(query: string): Promise<{ lat: number; lng: number } | undefined> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us,ca,mx&q=${encodeURIComponent(query)}`
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'BBDistributionTerminal/1.1 (https://github.com/BaBouchard/bb-distribution-terminal)',
      Accept: 'application/json'
    }
  })
  if (!response.ok) return undefined
  const rows = (await response.json()) as Array<{ lat: string; lon: string }>
  if (!rows[0]) return undefined
  return { lat: Number(rows[0].lat), lng: Number(rows[0].lon) }
}

const transport: TrackingTransport = { fetchText, geocode }

async function lookupOrder(
  order: Order,
  refreshFn?: (order: Order) => Promise<TrackingUpdate>
): Promise<TrackingUpdate> {
  if (refreshFn) return refreshFn(order)
  return refreshOrderTrackingCore(order, transport)
}

export async function refreshAllTrackableOrders(
  refreshFn?: (order: Order) => Promise<TrackingUpdate>
): Promise<void> {
  const orders = listTrackableOrders()
  if (!orders.length) return

  const withTracking = orders.filter((order) => order.trackingNumber.trim())
  const rest = orders.filter((order) => !order.trackingNumber.trim())

  if (!refreshFn && withTracking.length) {
    try {
      const updates = await refreshOrdersVia17Track(withTracking, geocode)
      for (const order of withTracking) {
        applyTrackingUpdate(
          order.id,
          updates.get(order.id) || { detail: '17TRACK — no update returned for this number yet' }
        )
      }
    } catch (error) {
      for (const order of withTracking) {
        applyTrackingUpdate(order.id, {
          detail: error instanceof Error ? error.message : 'Tracking refresh failed'
        })
      }
    }
  } else {
    for (const order of withTracking) {
      try {
        const update = await lookupOrder(order, refreshFn)
        applyTrackingUpdate(order.id, update)
      } catch (error) {
        applyTrackingUpdate(order.id, {
          detail: error instanceof Error ? error.message : 'Tracking refresh failed'
        })
      }
      await new Promise((resolve) => setTimeout(resolve, 350))
    }
  }

  for (const order of rest) {
    try {
      const update = await lookupOrder(order, refreshFn)
      applyTrackingUpdate(order.id, update)
    } catch (error) {
      applyTrackingUpdate(order.id, {
        detail: error instanceof Error ? error.message : 'Tracking refresh failed'
      })
    }
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
}

export async function refreshSingleOrder(
  orderId: number,
  refreshFn?: (order: Order) => Promise<TrackingUpdate>
): Promise<void> {
  const { listOrders } = await import('./database')
  const order = listOrders().find((item) => item.id === orderId)
  if (!order) throw new Error('Order not found')
  if (!order.trackingNumber.trim() && !order.confirmationUrl.trim()) {
    throw new Error('Add a tracking number or confirmation URL first')
  }
  const update = await lookupOrder(order, refreshFn)
  applyTrackingUpdate(orderId, update)
}

export { detectCarrier, carrierLabel, trackingPageUrl } from './tracking-core'
