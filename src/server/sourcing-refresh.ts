import crypto from 'node:crypto'
import type { SourcingCatalog, SourcingDeal, SourcingLink } from '../shared/types'
import { sourcingClient } from '../shared/sourcing-catalog'

const DEALS_URL = 'https://www.points4days.com/p/it@deals-home/_table/it@deals-card/cmd/load'
const IMAGE_ROOT = 'https://www.points4days.com/Local/points4days.com/Resources'

type LiveLink = [number, string, string, string, ...unknown[]]

interface LiveItem {
  f_image?: string | null
  f_links?: LiveLink[] | null
}

interface LiveDeal {
  t_f_id?: string
  t_f_title?: string
  t_f_retail?: number | null
  t_f_total?: number | null
  t_f_image?: string | null
  t_f_items?: LiveItem[] | null
}

function evpBytesToKey(password: string, salt: Buffer): { key: Buffer; iv: Buffer } {
  const keyLen = 32
  const ivLen = 16
  let mixed = Buffer.alloc(0)
  let prev = Buffer.alloc(0)
  const pass = Buffer.from(password)
  while (mixed.length < keyLen + ivLen) {
    prev = crypto.createHash('md5').update(Buffer.concat([prev, pass, salt])).digest()
    mixed = Buffer.concat([mixed, prev])
  }
  return { key: mixed.subarray(0, keyLen), iv: mixed.subarray(keyLen, keyLen + ivLen) }
}

function dealUrl(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    parsed.search = ''
    return parsed.href.replace(/\/$/, '').toLowerCase()
  } catch {
    return url.trim().toLowerCase()
  }
}

function imageUrl(path: string | null | undefined): string {
  if (!path) return ''
  if (path.startsWith('http')) return path
  return `${IMAGE_ROOT}${path.startsWith('/') ? path : `/${path}`}`
}

function checkedLabel(date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  }).format(date)
}

function knownPrices(): { byUrl: Map<string, SourcingLink>; extrasByUrl: Map<string, SourcingLink[]> } {
  const byUrl = new Map<string, SourcingLink>()
  const extrasByUrl = new Map<string, SourcingLink[]>()
  for (const deal of sourcingClient.deals) {
    const extras = deal.links.filter((link) => link.source === 'found')
    for (const link of deal.links) {
      if (link.source !== 'client') continue
      const key = dealUrl(link.url)
      byUrl.set(key, link)
      const bucket = extrasByUrl.get(key) ?? []
      bucket.push(...extras)
      extrasByUrl.set(key, bucket)
    }
  }
  return { byUrl, extrasByUrl }
}

function toCard(row: LiveDeal, known: ReturnType<typeof knownPrices>): SourcingDeal | null {
  const clientPays = Number(row.t_f_total)
  const title = row.t_f_title?.trim()
  if (!title || !Number.isFinite(clientPays)) return null

  const seen = new Set<string>()
  const links: SourcingLink[] = []
  const add = (link: SourcingLink): void => {
    const key = dealUrl(link.url)
    if (seen.has(key) || !(link.price < clientPays)) return
    seen.add(key)
    links.push(link)
  }

  for (const item of row.t_f_items ?? []) {
    for (const entry of item.f_links ?? []) {
      const url = typeof entry?.[3] === 'string' ? entry[3] : ''
      if (!url.startsWith('http')) continue
      const key = dealUrl(url)
      const knownLink = known.byUrl.get(key)
      if (knownLink) add(knownLink)
      for (const extra of known.extrasByUrl.get(key) ?? []) add(extra)
    }
  }

  if (!links.length) return null
  links.sort((a, b) => a.price - b.price)
  const image = imageUrl(row.t_f_image) || imageUrl(row.t_f_items?.find((item) => item.f_image)?.f_image)
  return {
    id: row.t_f_id || title,
    title,
    image,
    retail: Number.isFinite(Number(row.t_f_retail)) ? Number(row.t_f_retail) : 0,
    clientPays,
    links
  }
}

async function loadLiveDeals(): Promise<LiveDeal[]> {
  const response = await fetch(DEALS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0'
    },
    body: JSON.stringify({
      order: 'latest',
      startorder: 'latest',
      dialog: false,
      clearSelection: true,
      queryArg: 0,
      totals: 0,
      memorize: { enabled: false, view: false, ids: [] },
      direct: false,
      filters: {},
      limit: 100,
      page: 1
    })
  })
  if (!response.ok) throw new Error('Points4Days did not return the deal list')
  const session = (typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [])
    .join(';')
    .match(/SESSID=([^;]+)/)?.[1]
  if (!session) throw new Error('Points4Days did not start a session')
  const payload = (await response.json()) as { _encrypted?: string }
  if (!payload._encrypted) throw new Error('Points4Days returned an unreadable deal list')
  const packed = JSON.parse(payload._encrypted) as { ct: string; s: string }
  const { key, iv } = evpBytesToKey(session, Buffer.from(packed.s, 'hex'))
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv)
  const json = Buffer.concat([decipher.update(Buffer.from(packed.ct, 'base64')), decipher.final()]).toString('utf8')
  const decoded = JSON.parse(json) as { loadtable?: { data?: { data?: LiveDeal[] } }[] }
  return decoded.loadtable?.[0]?.data?.data ?? []
}

export async function refreshSourcingCatalog(): Promise<SourcingCatalog> {
  const rows = await loadLiveDeals()
  const known = knownPrices()
  const deals = rows.map((row) => toCard(row, known)).filter((deal): deal is SourcingDeal => deal !== null)
  return {
    name: sourcingClient.name,
    checkedOn: checkedLabel(),
    reviewed: rows.length,
    deals
  }
}
