import type { GiftCardMarketRate } from '../shared/types'

const ORIGIN = 'https://www.cardbear.com'

const RETAILERS: { name: string; path: string }[] = [
  { name: 'Best Buy', path: '/gift-card-discount/12/best-buy' },
  { name: 'Target', path: '/gift-card-discount/31/target' },
  { name: 'Lowe\'s', path: '/gift-card-discount/19/lowes' },
  { name: 'Home Depot', path: '/gift-card-discount/2/home-depot' }
]

function decode(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function retailerImage(html: string): string {
  return html.match(/src="(https:\/\/www\.cardbear\.com\/img\/medium\/[^"]+)"/)?.[1] || ''
}

function bestOffer(html: string): { seller: string; discount: number; offerUrl: string; logoUrl: string } | null {
  const rows = html.split('role="row"').slice(1)
  let best: { seller: string; discount: number; offerUrl: string; logoUrl: string } | null = null
  for (const row of rows) {
    const discountMatch = row.match(/(\d+(?:\.\d+)?)\s*<span>\s*%\s*<\/span>/)
    if (!discountMatch) continue
    const discount = Number(discountMatch[1])
    if (!Number.isFinite(discount)) continue
    const seller = decode(row.match(/alt="([^"]+)"/)?.[1] || row.match(/giftstore=([^"&]+)/)?.[1] || '')
    if (!seller) continue
    const href = row.match(/href="([^"]+)"/)?.[1]
    const logo = row.match(/src="(https:\/\/www\.cardbear\.com\/img\/[^"]+)"/)?.[1] || ''
    const offer = {
      seller,
      discount,
      offerUrl: href ? decode(href) : '',
      logoUrl: logo
    }
    if (!best || offer.discount > best.discount) best = offer
  }
  return best
}

async function loadRetailer(name: string, path: string): Promise<GiftCardMarketRate> {
  const pageUrl = `${ORIGIN}${path}`
  const response = await fetch(pageUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'text/html'
    }
  })
  if (!response.ok) {
    return { retailer: name, retailerImage: '', discount: null, seller: '', offerUrl: pageUrl, logoUrl: '' }
  }
  const html = await response.text()
  const offer = bestOffer(html)
  const image = retailerImage(html)
  if (!offer) {
    return { retailer: name, retailerImage: image, discount: null, seller: '', offerUrl: pageUrl, logoUrl: '' }
  }
  return {
    retailer: name,
    retailerImage: image,
    discount: offer.discount,
    seller: offer.seller,
    offerUrl: offer.offerUrl || pageUrl,
    logoUrl: offer.logoUrl
  }
}

export async function giftCardMarketRates(): Promise<GiftCardMarketRate[]> {
  return Promise.all(RETAILERS.map((retailer) => loadRetailer(retailer.name, retailer.path)))
}
