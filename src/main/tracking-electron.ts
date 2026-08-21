import { net } from 'electron'
import { applyTrackingUpdate, listTrackableOrders } from '../server/database'
import {
  USER_AGENT,
  refreshOrderTracking,
  type TrackingTransport
} from '../server/tracking-core'
import { refreshOrdersVia17Track } from '../server/tracking-api'
import type { Order, TrackingUpdate } from '../shared/types'

export { detectCarrier, trackingPageUrl, carrierLabel } from '../server/tracking-core'

async function fetchText(url: string): Promise<string> {
  const response = await net.fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/json' }
  })
  if (!response.ok) return ''
  return response.text()
}

async function geocode(query: string): Promise<{ lat: number; lng: number } | undefined> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us,ca,mx&q=${encodeURIComponent(query)}`
  const response = await net.fetch(url, {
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

export async function refreshOrderTrackingElectron(
  order: Parameters<typeof refreshOrderTracking>[0]
): ReturnType<typeof refreshOrderTracking> {
  return refreshOrderTracking(order, transport)
}

export async function refreshAllTrackableOrders(): Promise<void> {
  const orders = listTrackableOrders()
  if (!orders.length) return

  const withTracking = orders.filter((order) => order.trackingNumber.trim())
  const rest = orders.filter((order) => !order.trackingNumber.trim())

  if (withTracking.length) {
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
  }

  for (const order of rest) {
    try {
      const update = await refreshOrderTrackingElectron(order)
      applyTrackingUpdate(order.id, update)
    } catch (error) {
      applyTrackingUpdate(order.id, {
        detail: error instanceof Error ? error.message : 'Tracking refresh failed'
      })
    }
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
}

export async function refreshOrderTrackingForOrder(order: Order): Promise<TrackingUpdate> {
  return refreshOrderTrackingElectron(order)
}
