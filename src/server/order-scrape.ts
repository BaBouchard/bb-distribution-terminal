import type { ScrapedOrderDraft, ScrapedOrderItem } from '../shared/types'
import { detectCarrier } from '../shared/carrier'

const STEALTH_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-infobars',
  '--window-position=-32000,-32000',
  '--window-size=1280,900'
]

const STEALTH_INIT_SCRIPT = `
 Object.defineProperty(navigator, 'webdriver', { get: () => false });
 Object.defineProperty(navigator, 'plugins', {
   get: () => [1, 2, 3, 4, 5].map(() => ({ length: 1 })),
 });
 Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
 window.chrome = { runtime: {} };
`

const TRACKING_PATTERNS = [
  /\b(1Z[0-9A-Z]{16})\b/i,
  /\b(\d{12,22})\b/,
  /\b([A-Z]{2}\d{9}US)\b/i,
  /\b(TBA\d{12,})\b/i,
  /\b(\d{4}\s?\d{4}\s?\d{4})\b/
]

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function applyDiscount(amount: number, discountPercent: number): number {
  const rate = Math.min(100, Math.max(0, discountPercent)) / 100
  return money(amount * (1 - rate))
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

function supplierFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    const base = host.split('.')[0] || host
    return base.charAt(0).toUpperCase() + base.slice(1)
  } catch {
    return ''
  }
}

function parseMoney(raw: string | number | null | undefined): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return money(raw)
  if (typeof raw !== 'string') return undefined
  const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,(?=\d{3}\b)/g, '')
  const match = cleaned.match(/-?\d+(?:\.\d{1,2})?/)
  if (!match) return undefined
  const value = Number(match[0])
  return Number.isFinite(value) ? money(value) : undefined
}

function normalizeDate(raw: string | undefined): string {
  if (!raw?.trim()) return ''
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) {
    const m = raw.match(/(\d{4})-(\d{2})-(\d{2})/)
    return m ? `${m[1]}-${m[2]}-${m[3]}` : ''
  }
  return date.toISOString().slice(0, 10)
}

function skuFromName(name: string, index: number): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 18)
  return slug || `ITEM-${index + 1}`
}

function pickTracking(text: string): string {
  for (const pattern of TRACKING_PATTERNS) {
    const match = text.match(pattern)
    if (!match?.[1]) continue
    const candidate = match[1].replace(/\s+/g, '')
    if (detectCarrier(candidate) !== 'unknown' || /^1Z/i.test(candidate) || /^TBA/i.test(candidate)) {
      return candidate
    }
  }
  const ups = text.match(/\b(1Z[0-9A-Z]{16})\b/i)
  return ups?.[1] || ''
}

function pickOrderNumber(text: string, jsonOrders: string[]): string {
  for (const value of jsonOrders) {
    if (value.trim()) return value.trim()
  }
  const patterns = [
    /(?:order|confirmation|po|purchase\s*order)\s*(?:#|number|no\.?|id)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,})/i,
    /\border\s+([A-Z0-9-]{6,})\b/i
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match?.[1]) return match[1]
  }
  return ''
}

type PageExtract = {
  title: string
  hostname: string
  text: string
  jsonLd: unknown[]
  meta: Record<string, string>
  candidates: Array<{ name: string; quantity: number; price?: number; sku?: string }>
}

export type ConfirmationPageExtractor = (url: string) => Promise<PageExtract>

let confirmationPageExtractor: ConfirmationPageExtractor | null = null

export function setConfirmationPageExtractor(extractor: ConfirmationPageExtractor | null): void {
  confirmationPageExtractor = extractor
}

async function fetchPageExtract(url: string): Promise<PageExtract> {
  if (confirmationPageExtractor) {
    return confirmationPageExtractor(url)
  }

  const { chromium } = await import('playwright')
  const browser = await chromium.launch({
    headless: false,
    args: STEALTH_ARGS,
    ignoreDefaultArgs: ['--enable-automation']
  })
  try {
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 900 },
      locale: 'en-US'
    })
    await context.addInitScript(STEALTH_INIT_SCRIPT)
    const page = await context.newPage()
    try {
      const session = await context.newCDPSession(page)
      const target = await session.send('Browser.getWindowForTarget')
      await session.send('Browser.setWindowBounds', {
        windowId: target.windowId,
        bounds: { left: -32000, top: -32000, width: 800, height: 600, windowState: 'minimized' }
      })
    } catch {
      // best effort
    }
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.waitForTimeout(4500)

    const extract = await page.evaluate(() => {
      const meta: Record<string, string> = {}
      document.querySelectorAll('meta[property], meta[name]').forEach((el) => {
        const key =
          el.getAttribute('property') || el.getAttribute('name') || ''
        const content = el.getAttribute('content') || ''
        if (key && content) meta[key.toLowerCase()] = content
      })

      const jsonLd: unknown[] = []
      document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
        try {
          jsonLd.push(JSON.parse(script.textContent || 'null'))
        } catch {
          // ignore
        }
      })

      const candidates: Array<{ name: string; quantity: number; price?: number; sku?: string }> = []
      const itemSelectors = [
        '[data-testid*="item"]',
        '[class*="order-item"]',
        '[class*="line-item"]',
        '[class*="OrderItem"]',
        '.shipment-item',
        'li[class*="item"]'
      ]
      for (const selector of itemSelectors) {
        document.querySelectorAll(selector).forEach((node) => {
          const text = (node.textContent || '').replace(/\s+/g, ' ').trim()
          if (text.length < 8 || text.length > 400) return
          const nameEl =
            node.querySelector('h1,h2,h3,h4,a,[class*="title"],[class*="name"],[class*="product"]') ||
            null
          const name = (nameEl?.textContent || text.split('$')[0] || '').replace(/\s+/g, ' ').trim()
          if (name.length < 3) return
          const qtyMatch = text.match(/(?:qty|quantity|x)\s*[:=]?\s*(\d+)/i) || text.match(/\bx\s*(\d+)\b/i)
          const priceMatch = text.match(/\$\s*([\d,]+\.?\d{0,2})/)
          const skuMatch = text.match(/(?:sku|item\s*#|model)\s*[:=]?\s*([A-Z0-9-]{3,})/i)
          candidates.push({
            name: name.slice(0, 160),
            quantity: qtyMatch ? Number(qtyMatch[1]) : 1,
            price: priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : undefined,
            sku: skuMatch?.[1]
          })
        })
        if (candidates.length) break
      }

      return {
        title: document.title || '',
        hostname: location.hostname,
        text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120000),
        jsonLd,
        meta,
        candidates
      }
    })

    await context.close()
    return extract
  } finally {
    await browser.close().catch(() => undefined)
  }
}

function flattenJsonLd(nodes: unknown[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const visit = (value: unknown): void => {
    if (!value) return
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    if (typeof value !== 'object') return
    const obj = value as Record<string, unknown>
    out.push(obj)
    if (obj['@graph']) visit(obj['@graph'])
    if (obj.itemListElement) visit(obj.itemListElement)
    if (obj.acceptedOffer) visit(obj.acceptedOffer)
    if (obj.orderedItem) visit(obj.orderedItem)
  }
  visit(nodes)
  return out
}

function typeIncludes(node: Record<string, unknown>, type: string): boolean {
  const raw = node['@type']
  if (typeof raw === 'string') return raw.toLowerCase() === type.toLowerCase()
  if (Array.isArray(raw)) return raw.some((entry) => String(entry).toLowerCase() === type.toLowerCase())
  return false
}

function itemsFromJsonLd(nodes: Record<string, unknown>[]): ScrapedOrderItem[] {
  const items: ScrapedOrderItem[] = []
  for (const node of nodes) {
    if (!typeIncludes(node, 'Product') && !typeIncludes(node, 'Offer')) continue
    const name = String(node.name || '').trim()
    if (!name) continue
    const sku = String(node.sku || node.productID || node.mpn || '').trim()
    const quantity = Number(node.orderQuantity || node.quantity || 1) || 1
    const price =
      parseMoney(node.price as string | number) ||
      parseMoney((node.offers as { price?: string | number } | undefined)?.price) ||
      0
    items.push({
      sku: sku || skuFromName(name, items.length),
      productName: name,
      quantity,
      listUnitCost: price,
      unitCost: price
    })
  }

  for (const node of nodes) {
    if (!typeIncludes(node, 'Order')) continue
    const ordered = node.orderedItem
    const list = Array.isArray(ordered) ? ordered : ordered ? [ordered] : []
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue
      const obj = entry as Record<string, unknown>
      const product =
        obj.orderedItem && typeof obj.orderedItem === 'object'
          ? (obj.orderedItem as Record<string, unknown>)
          : obj
      const name = String(product.name || obj.name || '').trim()
      if (!name) continue
      const quantity = Number(obj.orderQuantity || product.quantity || 1) || 1
      const price =
        parseMoney(obj.price as string | number) ||
        parseMoney(product.price as string | number) ||
        0
      items.push({
        sku: String(product.sku || product.productID || '').trim() || skuFromName(name, items.length),
        productName: name,
        quantity,
        listUnitCost: price,
        unitCost: price
      })
    }
  }

  return dedupeItems(items)
}

function dedupeItems(items: ScrapedOrderItem[]): ScrapedOrderItem[] {
  const map = new Map<string, ScrapedOrderItem>()
  for (const item of items) {
    const key = `${item.sku}|${item.productName}|${item.listUnitCost}`
    const existing = map.get(key)
    if (existing) {
      existing.quantity += item.quantity
    } else {
      map.set(key, { ...item })
    }
  }
  return [...map.values()]
}

function itemsFromCandidates(
  candidates: PageExtract['candidates']
): ScrapedOrderItem[] {
  return dedupeItems(
    candidates
      .filter((entry) => entry.name.length >= 3)
      .slice(0, 20)
      .map((entry, index) => ({
        sku: entry.sku?.trim() || skuFromName(entry.name, index),
        productName: entry.name,
        quantity: Math.max(1, entry.quantity || 1),
        listUnitCost: entry.price ?? 0,
        unitCost: entry.price ?? 0
      }))
  )
}

function estimateItemsFromTotals(text: string, total: number | undefined): ScrapedOrderItem[] {
  if (!total || total <= 0) return []
  return [
    {
      sku: 'IMPORTED',
      productName: 'Imported order merchandise',
      quantity: 1,
      listUnitCost: total,
      unitCost: total
    }
  ]
}

function findLabeledMoney(text: string, labels: string[]): number | undefined {
  for (const label of labels) {
    const pattern = new RegExp(`${label}\\s*[:#]?\\s*\\$?\\s*([\\d,]+(?:\\.\\d{1,2})?)`, 'i')
    const match = text.match(pattern)
    if (match?.[1]) return parseMoney(match[1])
  }
  return undefined
}

export async function scrapeOrderConfirmation(
  confirmationUrl: string,
  discountPercent = 0
): Promise<ScrapedOrderDraft> {
  const url = confirmationUrl.trim()
  if (!isHttpUrl(url)) throw new Error('Enter a valid http(s) confirmation page URL')

  const page = await fetchPageExtract(url)
  const jsonNodes = flattenJsonLd(page.jsonLd)
  const warnings: string[] = []

  const orderNumbers = jsonNodes
    .filter((node) => typeIncludes(node, 'Order'))
    .map((node) => String(node.orderNumber || node.confirmationNumber || node.name || '').trim())
    .filter(Boolean)

  const vendorOrderNumber = pickOrderNumber(page.text, orderNumbers)
  const supplier =
    supplierFromUrl(url) ||
    page.meta['og:site_name'] ||
    page.title.split(/[-|·•]/)[0]?.trim() ||
    ''

  const trackingNumber = pickTracking(page.text)
  const orderedAt =
    normalizeDate(
      jsonNodes.find((node) => typeIncludes(node, 'Order'))?.orderDate as string | undefined
    ) ||
    normalizeDate(page.text.match(/ordered\s*(?:on)?\s*([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/i)?.[1]) ||
    new Date().toISOString().slice(0, 10)

  const eta =
    normalizeDate(page.text.match(/(?:arrives|delivery|eta)\s*(?:by|on)?\s*([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/i)?.[1]) ||
    ''

  let items = itemsFromJsonLd(jsonNodes)
  if (!items.length) items = itemsFromCandidates(page.candidates)

  const shipping =
    findLabeledMoney(page.text, [
      'shipping',
      'shipping & handling',
      'delivery fee',
      'freight',
      'shipping total'
    ]) || 0

  const merchandiseHint =
    findLabeledMoney(page.text, ['subtotal', 'merchandise', 'items', 'item\\(s\\) total']) ||
    findLabeledMoney(page.text, ['order total', 'grand total', 'total'])

  if (!items.length) {
    items = estimateItemsFromTotals(page.text, merchandiseHint)
    if (items.length) warnings.push('Could not find individual line items — used order total as one line.')
  }

  if (!items.length) {
    throw new Error('Could not find order items or totals on that confirmation page. Try manual entry.')
  }

  if (items.every((item) => item.listUnitCost <= 0) && merchandiseHint) {
    const share = money(merchandiseHint / items.length)
    items = items.map((item) => ({ ...item, listUnitCost: share, unitCost: share }))
    warnings.push('Split merchandise total evenly across detected items.')
  }

  const discountedItems = items.map((item) => ({
    ...item,
    unitCost: applyDiscount(item.listUnitCost, discountPercent)
  }))

  const listMerchandiseTotal = money(
    discountedItems.reduce((sum, item) => sum + item.listUnitCost * item.quantity, 0)
  )
  const merchandiseTotal = money(
    discountedItems.reduce((sum, item) => sum + item.unitCost * item.quantity, 0)
  )
  const listFreightCost = money(shipping)
  const freightCost = applyDiscount(listFreightCost, discountPercent)

  const reference = vendorOrderNumber
    ? `${supplier || 'Order'}-${vendorOrderNumber}`.replace(/\s+/g, '')
    : `IMP-${Date.now().toString().slice(-8)}`

  const notesParts = [
    `Imported from confirmation page`,
    discountPercent > 0 ? `Gift card discount ${discountPercent}% applied to spend` : '',
    trackingNumber ? `Detected tracking ${trackingNumber}` : ''
  ].filter(Boolean)

  if (!vendorOrderNumber) warnings.push('Order number was not clearly found — review the reference field.')
  if (!trackingNumber) warnings.push('No tracking number detected — you can add it after import.')
  if (discountPercent < 0 || discountPercent > 100) {
    throw new Error('Discount rate must be between 0 and 100')
  }

  return {
    reference,
    supplier,
    vendorOrderNumber,
    orderedAt,
    eta,
    freightCost,
    listFreightCost,
    trackingNumber,
    confirmationUrl: url,
    notes: notesParts.join(' · '),
    discountPercent,
    listMerchandiseTotal,
    merchandiseTotal,
    listGrandTotal: money(listMerchandiseTotal + listFreightCost),
    grandTotal: money(merchandiseTotal + freightCost),
    items: discountedItems,
    warnings
  }
}
