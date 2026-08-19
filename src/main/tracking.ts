import { BrowserWindow, net } from 'electron'
import type { Order, OrderStatus, TrackingUpdate } from '../shared/types'
import { applyTrackingUpdate, listTrackableOrders } from './database'

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'

const STATUS_RANK: Record<OrderStatus, number> = {
  cancelled: 0,
  processing: 1,
  shipped: 2,
  delivered: 3,
  received: 4
}

export function detectCarrier(tracking: string): string {
  const value = tracking.replace(/[\s-]/g, '').toUpperCase()
  if (!value) return ''
  if (/^1Z[0-9A-Z]{16}$/.test(value)) return 'ups'
  if (/^(TBA|TBM|TBC|TBP)[0-9A-Z]+$/.test(value)) return 'amazon'
  if (/^JD\d{18}$/.test(value) || /^JJD\d+/i.test(value)) return 'dhl'
  if (/^9\d{15,21}$/.test(value) || /^(420\d{5})?9\d{15,21}$/.test(value)) return 'usps'
  if (/^96\d{20}$/.test(value) || /^\d{12}$/.test(value) || /^\d{14}$/.test(value) || /^\d{15}$/.test(value)) {
    return 'fedex'
  }
  if (/^\d{10}$/.test(value) || /^\d{11}$/.test(value)) return 'dhl'
  return 'unknown'
}

export function trackingPageUrl(tracking: string, carrier = detectCarrier(tracking)): string {
  const number = tracking.trim()
  if (!number) return ''
  switch (carrier) {
    case 'ups':
      return `https://www.ups.com/track?tracknum=${encodeURIComponent(number)}`
    case 'fedex':
      return `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(number)}`
    case 'usps':
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(number)}`
    case 'dhl':
      return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${encodeURIComponent(number)}`
    case 'amazon':
      return `https://www.amazon.com/progress-tracker/package/?trackingId=${encodeURIComponent(number)}`
    default:
      return `https://www.aftership.com/track/${encodeURIComponent(number)}`
  }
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
  if (/\b(order (has been )?cancell?ed|cancell?ed|voided|refunded)\b/i.test(hay)) return 'cancelled'
  if (/\b(delivered|delivery complete|left at the|package was delivered|picked up by the customer)\b/i.test(hay)) {
    return 'delivered'
  }
  if (
    /\b(out for delivery|in transit|on the way|shipped|departed|accepted|origin scan|destination scan|arrived at|in possession|package received by)\b/i.test(
      hay
    )
  ) {
    return 'shipped'
  }
  if (/\b(processing|preparing|label created|pre-?shipment|confirmed|pending|order placed|not yet shipped)\b/i.test(hay)) {
    return 'processing'
  }
  return undefined
}

function parseCoords(text: string): { lat: number; lng: number } | undefined {
  const pairs: Array<[RegExp, boolean]> = [
    [/"latitude"\s*:\s*(-?\d+\.\d+)\s*,\s*"longitude"\s*:\s*(-?\d+\.\d+)/i, false],
    [/"lat"\s*:\s*(-?\d+\.\d+)\s*,\s*"lng"\s*:\s*(-?\d+\.\d+)/i, false],
    [/"longitude"\s*:\s*(-?\d+\.\d+)\s*,\s*"latitude"\s*:\s*(-?\d+\.\d+)/i, true],
    [/"lng"\s*:\s*(-?\d+\.\d+)\s*,\s*"lat"\s*:\s*(-?\d+\.\d+)/i, true]
  ]
  for (const [pattern, lonFirst] of pairs) {
    const match = text.match(pattern)
    if (!match) continue
    const first = Number(match[1])
    const second = Number(match[2])
    const lat = lonFirst ? second : first
    const lng = lonFirst ? first : second
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }
  }
  return undefined
}

function parseLocation(text: string): string | undefined {
  const cityState = text.match(
    /\b([A-Z][a-zA-Z]+(?:[ .'-][A-Z][a-zA-Z]+)*),\s*([A-Z]{2})(?:\s+\d{5})?\b/
  )
  if (cityState) return `${cityState[1]}, ${cityState[2]}`
  const cityRegion = text.match(
    /\b([A-Z][a-zA-Z]+(?:[ .'-][A-Z][a-zA-Z]+)*),\s*([A-Z][a-zA-Z]+),\s*(United States|USA|Canada|Mexico)\b/
  )
  if (cityRegion) return `${cityRegion[1]}, ${cityRegion[2]}`
  return undefined
}

async function fetchText(url: string): Promise<string> {
  const response = await net.fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/json' }
  })
  if (!response.ok) return ''
  return response.text()
}

async function loadRenderedText(url: string, waitMs = 3500): Promise<string> {
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      sandbox: true,
      javascript: true,
      images: false,
      offscreen: true
    }
  })
  try {
    await Promise.race([
      window.loadURL(url, { userAgent: USER_AGENT }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out loading page')), 12000))
    ])
    await new Promise((resolve) => setTimeout(resolve, waitMs))
    const text = (await window.webContents.executeJavaScript(
      'document.body ? document.body.innerText : ""'
    )) as string
    const html = (await window.webContents.executeJavaScript(
      'document.documentElement ? document.documentElement.outerHTML : ""'
    )) as string
    return `${text}\n${html}`
  } finally {
    if (!window.isDestroyed()) window.destroy()
  }
}

async function geocode(query: string): Promise<{ lat: number; lng: number } | undefined> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`
  const response = await net.fetch(url, {
    headers: {
      'User-Agent': 'BBDistributionTerminal/1.0 (https://github.com/BaBouchard/bb-distribution-terminal)',
      Accept: 'application/json'
    }
  })
  if (!response.ok) return undefined
  const rows = (await response.json()) as Array<{ lat: string; lon: string }>
  if (!rows[0]) return undefined
  return { lat: Number(rows[0].lat), lng: Number(rows[0].lon) }
}

function mergeStatus(current: OrderStatus, incoming?: OrderStatus): OrderStatus {
  if (!incoming) return current
  if (current === 'received') return current
  if (incoming === 'cancelled' && current !== 'delivered' && current !== 'received') return 'cancelled'
  if (STATUS_RANK[incoming] > STATUS_RANK[current] && incoming !== 'cancelled') return incoming
  return current
}

async function readSources(order: Order): Promise<string> {
  const chunks: string[] = []
  const urls: string[] = []
  if (order.confirmationUrl && isHttpUrl(order.confirmationUrl)) urls.push(order.confirmationUrl.trim())
  if (order.trackingNumber.trim()) {
    urls.push(trackingPageUrl(order.trackingNumber, order.carrier || detectCarrier(order.trackingNumber)))
  }
  for (const url of urls) {
    try {
      const raw = await fetchText(url)
      chunks.push(raw)
      const looksEmpty = raw.replace(/<[^>]+>/g, '').trim().length < 200
      if (looksEmpty || /id="root"|id="app"|__NEXT_DATA__/i.test(raw)) {
        chunks.push(await loadRenderedText(url))
      }
    } catch {
      try {
        chunks.push(await loadRenderedText(url))
      } catch {
        // Keep going; other sources may still resolve.
      }
    }
  }
  return chunks.join('\n')
}

export async function refreshOrderTracking(order: Order): Promise<TrackingUpdate> {
  const blob = await readSources(order)
  if (!blob.trim()) {
    return { detail: 'No tracking or confirmation page could be read yet.' }
  }
  const status = parseStatus(blob)
  const coords = parseCoords(blob)
  const locationLabel = parseLocation(blob)
  let lat = coords?.lat ?? null
  let lng = coords?.lng ?? null
  if (locationLabel && (lat == null || lng == null)) {
    const geo = await geocode(locationLabel)
    if (geo) {
      lat = geo.lat
      lng = geo.lng
    }
  }
  const nextStatus = mergeStatus(order.status, status)
  return {
    status: nextStatus,
    carrier: order.carrier || detectCarrier(order.trackingNumber),
    locationLabel: locationLabel || order.lastLocation,
    lat,
    lng,
    detail: status ? `Parsed ${nextStatus}${locationLabel ? ` in ${locationLabel}` : ''}` : 'No status keywords found'
  }
}

export async function refreshAllTrackableOrders(): Promise<void> {
  const orders = listTrackableOrders()
  for (const order of orders) {
    try {
      const update = await refreshOrderTracking(order)
      applyTrackingUpdate(order.id, update)
    } catch {
      applyTrackingUpdate(order.id, { detail: 'Tracking refresh failed' })
    }
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
}
