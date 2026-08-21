import type { OrderStatus, ShipmentTrackingDetail, TrackingHistoryEvent } from '../shared/types'

const TRACK_URL = 'https://t.17track.net/en#nums='
const STEALTH_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-infobars',
  '--window-position=-32000,-32000',
  '--window-size=400,300',
  '--hide-scrollbars'
]

const STEALTH_INIT_SCRIPT = `
 Object.defineProperty(navigator, 'webdriver', { get: () => false });
 Object.defineProperty(navigator, 'plugins', {
   get: () => [1, 2, 3, 4, 5].map(() => ({ length: 1 })),
 });
 Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
 window.chrome = { runtime: {} };
`

/** Optional invisible collector (Electron hidden BrowserWindow). When set, Playwright never opens. */
export type SeventeenTrackRestApiCollector = (url: string) => Promise<unknown[]>

let restApiCollector: SeventeenTrackRestApiCollector | null = null

export function setSeventeenTrackRestApiCollector(collector: SeventeenTrackRestApiCollector | null): void {
  restApiCollector = collector
}

type TrackAddress = {
  country?: string | null
  state?: string | null
  city?: string | null
  coordinates?: { longitude?: string | null; latitude?: string | null }
}

export type Parsed17Track = {
  status?: OrderStatus
  locationLabel?: string
  lat?: number | null
  lng?: number | null
  detail: string
  carrierHint?: string
}

export function mapMainStatus(status: string | undefined, subStatus: string | undefined): OrderStatus | undefined {
  const main = (status || '').trim()
  const sub = (subStatus || '').trim()
  if (!main) return undefined
  if (main === 'Delivered') return 'delivered'
  if (
    main === 'InTransit' ||
    main === 'OutForDelivery' ||
    main === 'AvailableForPickup' ||
    main === 'Expired' ||
    main === 'PickedUp'
  ) {
    return 'shipped'
  }
  if (main === 'InfoReceived' || main === 'NotFound') return 'processing'
  if (main === 'Exception' || main === 'DeliveryFailure') {
    if (/Cancel|Returned|Rejected|Lost|Destroyed/i.test(sub)) return 'cancelled'
    return 'shipped'
  }
  return undefined
}

function formatAddress(address: TrackAddress | undefined, fallback?: string): string | undefined {
  if (fallback?.trim()) return fallback.trim()
  if (!address) return undefined
  const city = address.city?.trim()
  const state = address.state?.trim()
  const country = address.country?.trim()
  if (city && state) return `${city}, ${state}`
  if (city && country) return `${city}, ${country}`
  if (state && country) return `${state}, ${country}`
  return city || state || country || undefined
}

function coordsFromAddress(address: TrackAddress | undefined): { lat: number; lng: number } | undefined {
  const latRaw = address?.coordinates?.latitude
  const lngRaw = address?.coordinates?.longitude
  if (latRaw == null || lngRaw == null || latRaw === '' || lngRaw === '') return undefined
  const lat = Number(latRaw)
  const lng = Number(lngRaw)
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    return { lat, lng }
  }
  return undefined
}

type ScrapeEvent = {
  time_iso?: string | null
  time_utc?: string | null
  time_raw?: { date?: string | null; time?: string | null; timezone?: string | null } | null
  description?: string | null
  location?: string | null
  address?: TrackAddress | null
}

type ScrapeProvider = {
  provider?: {
    name?: string | null
    tel?: string | null
    homepage?: string | null
  } | null
  service_type?: string | null
  latest_sync_time?: string | null
  events?: ScrapeEvent[] | null
}

type ScrapeShipmentPayload = {
  latest_status?: { status?: string; sub_status?: string; sub_status_descr?: string | null }
  latest_event?: ScrapeEvent | null
  misc_info?: { service_type?: string | null }
  shipping_info?: {
    shipper_address?: TrackAddress | null
    recipient_address?: TrackAddress | null
  } | null
  time_metrics?: {
    days_of_transit?: number | null
    estimated_delivery_date?: { from?: string | null; to?: string | null; source?: string | null } | null
  } | null
  milestone?: Array<{ key_stage?: string; time_iso?: string | null; time_raw?: ScrapeEvent['time_raw'] }> | null
  tracking?: { providers?: ScrapeProvider[] | null } | null
}

type ScrapeShipmentItem = {
  number?: string
  prior_status?: string
  shipment?: ScrapeShipmentPayload | null
}

type RestApiBody = {
  meta?: { code?: number; message?: string }
  shipments?: ScrapeShipmentItem[]
  dat?: {
    track?: {
      e?: number
      z0?: Array<{ a: string; c: string; z: string }>
      z1?: Array<{ a: string; c: string; z: string }>
    }
  }
}

type BrowserHandle = {
  newContext(opts?: Record<string, unknown>): Promise<{
    addInitScript(script: string): Promise<void>
    newPage(): Promise<ScrapePage>
    newCDPSession?(page: ScrapePage): Promise<{
      send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>
    }>
    close(): Promise<void>
  }>
  close(): Promise<void>
  isConnected(): boolean
}

type ScrapePage = {
  goto(url: string, opts?: Record<string, unknown>): Promise<void>
  waitForTimeout(ms: number): Promise<void>
  on(event: 'response', handler: (response: ScrapeResponse) => void): void
  close(): Promise<void>
  isClosed(): boolean
}

type ScrapeResponse = {
  url(): string
  status(): number
  json(): Promise<unknown>
}

let browserPromise: Promise<BrowserHandle | null> | null = null
let sharedBrowser: BrowserHandle | null = null

async function getBrowser(): Promise<BrowserHandle | null> {
  if (sharedBrowser?.isConnected()) return sharedBrowser
  if (browserPromise) return browserPromise

  browserPromise = (async () => {
    try {
      const { chromium } = await import('playwright')
      sharedBrowser = (await chromium.launch({
        headless: false,
        args: STEALTH_ARGS,
        ignoreDefaultArgs: ['--enable-automation']
      })) as BrowserHandle
      return sharedBrowser
    } catch {
      sharedBrowser = null
      return null
    } finally {
      browserPromise = null
    }
  })()

  return browserPromise
}

const LEGACY_STATUS: Record<number, string> = {
  0: 'InfoReceived',
  10: 'InTransit',
  20: 'InTransit',
  30: 'InTransit',
  35: 'OutForDelivery',
  40: 'Delivered',
  50: 'Exception',
  60: 'Exception'
}

function providerName(item: ScrapeShipmentItem): string | undefined {
  return item.shipment?.tracking?.providers?.[0]?.provider?.name?.trim() || undefined
}

function formatEventTime(event: ScrapeEvent): string {
  if (event.time_iso?.trim()) {
    const date = new Date(event.time_iso)
    if (!Number.isNaN(date.getTime())) return date.toLocaleString()
  }
  const raw = event.time_raw
  if (raw?.date?.trim()) {
    const time = raw.time?.trim() || ''
    const zone = raw.timezone?.trim() || ''
    return [raw.date, time, zone].filter(Boolean).join(' ')
  }
  return event.time_utc?.trim() || ''
}

function formatLocationLabel(address: TrackAddress | undefined | null, fallback?: string | null): string {
  return formatAddress(address ?? undefined, fallback ?? undefined) || ''
}

function buildShipmentDetail(item: ScrapeShipmentItem): ShipmentTrackingDetail {
  const number = item.number?.trim() || ''
  const track = item.shipment
  const prior = item.prior_status?.trim() || ''
  const latest = track?.latest_status
  const latestEvent = track?.latest_event
  const events: TrackingHistoryEvent[] = []

  for (const providerEntry of track?.tracking?.providers ?? []) {
    const provider = providerEntry.provider?.name?.trim() || 'Carrier'
    for (const event of providerEntry.events ?? []) {
      const description = event.description?.trim()
      if (!description) continue
      events.push({
        time: formatEventTime(event),
        location: formatLocationLabel(event.address, event.location),
        description,
        provider
      })
    }
  }

  events.sort((a, b) => {
    const aTime = Date.parse(a.time)
    const bTime = Date.parse(b.time)
    if (Number.isFinite(aTime) && Number.isFinite(bTime)) return bTime - aTime
    return b.description.localeCompare(a.description)
  })

  const milestones =
    track?.milestone?.map((entry) => ({
      stage: entry.key_stage?.trim() || 'Update',
      time: entry.time_iso?.trim() || (entry.time_raw?.date ? formatEventTime({ time_raw: entry.time_raw }) : null)
    })) ?? []

  const providers =
    track?.tracking?.providers?.map((entry) => ({
      name: entry.provider?.name?.trim() || '',
      phone: entry.provider?.tel?.trim() || '',
      website: entry.provider?.homepage?.trim() || '',
      serviceType: entry.service_type?.trim() || '',
      lastSync: entry.latest_sync_time?.trim() || ''
    })) ?? []

  const estimated = track?.time_metrics?.estimated_delivery_date?.to?.trim() || ''
  const estimatedFormatted = estimated
    ? (() => {
        const date = new Date(estimated)
        return Number.isNaN(date.getTime()) ? estimated : date.toLocaleString()
      })()
    : ''

  const status = latest?.status?.trim() || prior || 'Unknown'
  const subStatus = latest?.sub_status_descr?.trim() || latest?.sub_status?.trim() || ''
  const locationLabel = formatLocationLabel(latestEvent?.address, latestEvent?.location)

  return {
    trackingNumber: number,
    carrier: providerName(item) || '',
    serviceType: track?.misc_info?.service_type?.trim() || providers[0]?.serviceType || '',
    status,
    subStatus,
    locationLabel,
    estimatedDelivery: estimatedFormatted,
    shipperLocation: formatLocationLabel(track?.shipping_info?.shipper_address),
    recipientLocation: formatLocationLabel(track?.shipping_info?.recipient_address),
    daysInTransit:
      track?.time_metrics?.days_of_transit === null || track?.time_metrics?.days_of_transit === undefined
        ? null
        : Number(track.time_metrics.days_of_transit),
    trackingUrl: trackingPageUrl17Track(number),
    events,
    milestones,
    providers,
    message:
      !track && prior
        ? prior
        : !events.length && !latestEvent?.description
          ? 'Waiting for carrier scan updates'
          : ''
  }
}

function rawItemScore(item: ScrapeShipmentItem): number {
  const events = item.shipment?.tracking?.providers?.reduce((sum, p) => sum + (p.events?.length ?? 0), 0) ?? 0
  const hasLatest = item.shipment?.latest_event ? 1 : 0
  const hasStatus = item.shipment?.latest_status ? 1 : 0
  return events * 10 + hasLatest * 5 + hasStatus
}

function mergeRawItems(target: Map<string, ScrapeShipmentItem>, incoming: ScrapeShipmentItem[]): void {
  for (const item of incoming) {
    const number = item.number?.trim()
    if (!number) continue
    const existing = target.get(number)
    if (!existing || rawItemScore(item) >= rawItemScore(existing)) {
      target.set(number, item)
    }
  }
}

export function parseScrapedShipmentItem(item: ScrapeShipmentItem): Parsed17Track {
  const track = item.shipment
  const prior = item.prior_status?.trim()
  if (!track) {
    const status = mapMainStatus(prior, undefined)
    return {
      status,
      detail: `17TRACK — ${prior || 'Waiting for carrier scan'}`
    }
  }

  const latest = track.latest_status
  const event = track.latest_event
  const status = mapMainStatus(latest?.status || prior, latest?.sub_status)
  const locationLabel = formatAddress(event?.address ?? undefined, event?.location ?? undefined)
  const coords = coordsFromAddress(event?.address ?? undefined)
  const eventText =
    event?.description ||
    latest?.sub_status_descr ||
    latest?.sub_status ||
    latest?.status ||
    prior ||
    'Waiting for carrier updates'

  return {
    status,
    locationLabel,
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
    carrierHint: track.misc_info?.service_type || providerName(item),
    detail: `17TRACK — ${eventText}${locationLabel ? ` · ${locationLabel}` : ''}`
  }
}

function parseLegacyRestApi(body: RestApiBody, numbers: string[]): Map<string, Parsed17Track> {
  const results = new Map<string, Parsed17Track>()
  const track = body.dat?.track
  if (!track) return results

  const events = [...(track.z1 ?? []), ...(track.z0 ?? [])]
  if (!events.length) return results

  const latest = events.sort((a, b) => new Date(b.a).getTime() - new Date(a.a).getTime())[0]
  const mainStatus = LEGACY_STATUS[track.e ?? 0] ?? 'InfoReceived'
  const status = mapMainStatus(mainStatus, undefined)
  const locationLabel = latest.c?.trim() || undefined
  const parsed: Parsed17Track = {
    status,
    locationLabel,
    lat: null,
    lng: null,
    detail: `17TRACK — ${latest.z}${locationLabel ? ` · ${locationLabel}` : ''}`
  }

  for (const number of numbers) results.set(number, parsed)
  return results
}

function mergeShipmentMaps(
  target: Map<string, Parsed17Track>,
  incoming: Map<string, Parsed17Track>
): void {
  for (const [number, parsed] of incoming) {
    const existing = target.get(number)
    if (!existing) {
      target.set(number, parsed)
      continue
    }
    const existingHasLocation = Boolean(existing.locationLabel)
    const incomingHasLocation = Boolean(parsed.locationLabel)
    const existingHasStatus = Boolean(existing.status && existing.status !== 'processing')
    const incomingHasStatus = Boolean(parsed.status && parsed.status !== 'processing')
    if ((!existingHasLocation && incomingHasLocation) || (!existingHasStatus && incomingHasStatus)) {
      target.set(number, parsed)
    }
  }
}

function parseRestApiBody(body: RestApiBody, numbers: string[]): Map<string, Parsed17Track> {
  const results = new Map<string, Parsed17Track>()
  const code = body.meta?.code
  if (code === -14) return results

  if (body.shipments?.length) {
    for (const item of body.shipments) {
      const number = item.number?.trim()
      if (!number) continue
      results.set(number, parseScrapedShipmentItem(item))
    }
    return results
  }

  return parseLegacyRestApi(body, numbers)
}

function isUsefulResponse(body: RestApiBody): boolean {
  if (body.meta?.code === -14) return false
  if (body.shipments?.some((item) => item.shipment?.latest_event || item.shipment?.latest_status)) return true
  if (body.dat?.track?.z0?.length || body.dat?.track?.z1?.length) return true
  return body.meta?.code === 200
}

export function trackingPageUrl17Track(trackingNumbers: string | string[]): string {
  const numbers = (Array.isArray(trackingNumbers) ? trackingNumbers : [trackingNumbers])
    .map((value) => value.trim())
    .filter(Boolean)
  if (!numbers.length) return 'https://t.17track.net/en'
  return `${TRACK_URL}${numbers.join(',')}`
}

async function hidePlaywrightWindow(
  context: Awaited<ReturnType<BrowserHandle['newContext']>>,
  page: ScrapePage
): Promise<void> {
  try {
    if (!context.newCDPSession) return
    const session = await context.newCDPSession(page)
    const target = await session.send('Browser.getWindowForTarget')
    const windowId = Number(target.windowId)
    if (!Number.isFinite(windowId)) return
    await session.send('Browser.setWindowBounds', {
      windowId,
      bounds: { left: -32000, top: -32000, width: 400, height: 300, windowState: 'minimized' }
    })
  } catch {
    // Best-effort only — Electron path never needs this.
  }
}

async function ingestRestApiBodies(
  bodies: unknown[],
  cleaned: string[],
  parsed: Map<string, Parsed17Track>,
  raw: Map<string, ScrapeShipmentItem>
): Promise<void> {
  for (const entry of bodies) {
    const body = entry as RestApiBody
    if (!isUsefulResponse(body)) continue
    if (body.shipments?.length) mergeRawItems(raw, body.shipments)
    mergeShipmentMaps(parsed, parseRestApiBody(body, cleaned))
  }
}

type ScrapeRunResult = {
  parsed: Map<string, Parsed17Track>
  raw: Map<string, ScrapeShipmentItem>
}

async function run17TrackScrape(numbers: string[]): Promise<ScrapeRunResult> {
  const cleaned = [...new Set(numbers.map((value) => value.trim()).filter(Boolean))]
  const parsed = new Map<string, Parsed17Track>()
  const raw = new Map<string, ScrapeShipmentItem>()
  if (!cleaned.length) return { parsed, raw }

  const trackUrl = trackingPageUrl17Track(cleaned)

  // Prefer Electron's invisible window — no Chromium popup for the user.
  if (restApiCollector) {
    try {
      const bodies = await restApiCollector(trackUrl)
      await ingestRestApiBodies(bodies, cleaned, parsed, raw)
    } catch (error) {
      const message = error instanceof Error ? error.message : '17TRACK scrape failed'
      for (const number of cleaned) {
        parsed.set(number, {
          detail: `17TRACK — ${message} · Open ${trackingPageUrl17Track(number)}`
        })
      }
      return { parsed, raw }
    }

    for (const number of cleaned) {
      if (!parsed.has(number)) {
        parsed.set(number, {
          detail: `17TRACK — no live data yet (carrier may still be syncing) · ${trackingPageUrl17Track(number)}`
        })
      }
    }
    return { parsed, raw }
  }

  const browser = await getBrowser()
  if (!browser) {
    for (const number of cleaned) {
      parsed.set(number, {
        detail: `17TRACK — install Chromium for Playwright: npx playwright install chromium · ${trackingPageUrl17Track(number)}`
      })
    }
    return { parsed, raw }
  }

  let context: Awaited<ReturnType<BrowserHandle['newContext']>> | null = null
  let page: ScrapePage | null = null

  try {
    context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'en-US',
      timezoneId: 'Asia/Shanghai'
    })
    await context.addInitScript(STEALTH_INIT_SCRIPT)
    page = await context.newPage()
    await hidePlaywrightWindow(context, page)

    page.on('response', (response) => {
      void (async () => {
        if (!response.url().includes('/track/restapi') || response.status() !== 200) return
        try {
          const body = (await response.json()) as RestApiBody
          if (!isUsefulResponse(body)) return
          if (body.shipments?.length) mergeRawItems(raw, body.shipments)
          mergeShipmentMaps(parsed, parseRestApiBody(body, cleaned))
        } catch {
          // ignore malformed payloads
        }
      })()
    })

    await page.goto(trackUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    })
    await hidePlaywrightWindow(context, page)
    await page.waitForTimeout(12000)
  } catch (error) {
    const message = error instanceof Error ? error.message : '17TRACK scrape failed'
    for (const number of cleaned) {
      if (!parsed.has(number)) {
        parsed.set(number, {
          detail: `17TRACK — ${message} · Open ${trackingPageUrl17Track(number)}`
        })
      }
    }
  } finally {
    if (page && !page.isClosed()) await page.close().catch(() => undefined)
    if (context) await context.close().catch(() => undefined)
  }

  for (const number of cleaned) {
    if (!parsed.has(number)) {
      parsed.set(number, {
        detail: `17TRACK — no live data yet (carrier may still be syncing) · ${trackingPageUrl17Track(number)}`
      })
    }
  }

  return { parsed, raw }
}

export async function scrape17TrackNumbers(numbers: string[]): Promise<Map<string, Parsed17Track>> {
  const result = await run17TrackScrape(numbers)
  return result.parsed
}

export async function scrape17TrackDetails(numbers: string[]): Promise<Map<string, ShipmentTrackingDetail>> {
  const result = await run17TrackScrape(numbers)
  const details = new Map<string, ShipmentTrackingDetail>()
  const cleaned = [...new Set(numbers.map((value) => value.trim()).filter(Boolean))]

  for (const number of cleaned) {
    const item = result.raw.get(number)
    if (item) {
      details.set(number, buildShipmentDetail(item))
      continue
    }
    const parsed = result.parsed.get(number)
    details.set(number, {
      trackingNumber: number,
      carrier: '',
      serviceType: '',
      status: parsed?.status || 'Unknown',
      subStatus: '',
      locationLabel: parsed?.locationLabel || '',
      estimatedDelivery: '',
      shipperLocation: '',
      recipientLocation: '',
      daysInTransit: null,
      trackingUrl: trackingPageUrl17Track(number),
      events: [],
      milestones: [],
      providers: [],
      message: parsed?.detail || 'No tracking history available yet'
    })
  }

  return details
}

export async function closeTrackingBrowser(): Promise<void> {
  if (sharedBrowser?.isConnected()) {
    await sharedBrowser.close().catch(() => undefined)
  }
  sharedBrowser = null
}
