const RETAILERS = [
  'The Home Depot',
  'Home Depot',
  "Lowe's",
  'Lowes',
  'Best Buy',
  'Target',
  'Amazon',
  'Walmart',
  'Apple',
  'Nike',
  'Adidas',
  'Starbucks',
  'Sephora',
  'Ulta',
  "Macy's",
  'Nordstrom',
  'Costco',
  "Sam's Club",
  'DoorDash',
  'Uber Eats',
  'Uber',
  'Airbnb',
  'GameStop',
  'PlayStation',
  'Xbox',
  'Nintendo',
  'Google Play',
  'Steam',
  'Roblox',
  'Visa',
  'Mastercard',
  'American Express',
  'eBay',
  'Delta',
  'Southwest',
  'Foot Locker',
  'Sony',
  'Razer'
]

const CODE_RE =
  /(?:e-?gift\s*)?(?:gift\s*)?card\s*(?:number|code|#|no\.?|id)?|claim\s*code|redemption\s*code|certificate\s*(?:number|code)/i
const PIN_RE = /\b(?:pin|security\s*code|access\s*code)\b/i

function money(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}

function parseMoney(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return money(raw)
  const match = String(raw || '').replace(/,(?=\d{3}\b)/g, '').match(/-?\d+(?:\.\d{1,2})?/)
  if (!match) return null
  const value = Number(match[0])
  return Number.isFinite(value) ? money(value) : null
}

function compact(value) {
  return String(value || '').replace(/[\s-]+/g, '').toUpperCase()
}

function looksLikeCode(value) {
  const code = compact(value)
  if (!/^[A-Z0-9]{8,24}$/.test(code)) return false
  if (!/\d/.test(code)) return false
  if (/^(19|20)\d{6}$/.test(code)) return false
  if (/^\d{10,11}$/.test(code)) return false
  if (/^\d{5}$/.test(code)) return false
  return true
}

function looksLikePin(value) {
  const pin = compact(value)
  return /^\d{3,8}$/.test(pin)
}

function cleanRetailer(name) {
  const found = RETAILERS.find((brand) => brand.toLowerCase() === String(name || '').trim().toLowerCase())
  if (!found) return String(name || '').trim()
  if (found === 'Lowes') return "Lowe's"
  if (found === 'Home Depot') return 'The Home Depot'
  return found
}

function haystack(scan) {
  return [scan.title, ...(scan.headings || []), scan.text, ...(scan.hidden || []), ...(scan.blocks || [])]
    .filter(Boolean)
    .join('\n')
}

function guessRetailer(scan) {
  const source = `${scan.title}\n${(scan.headings || []).join('\n')}\n${(scan.text || '').slice(0, 2500)}`
  let best = ''
  let bestAt = Infinity
  for (const brand of RETAILERS) {
    const at = source.toLowerCase().indexOf(brand.toLowerCase())
    if (at >= 0 && at < bestAt) {
      best = brand
      bestAt = at
    }
  }
  if (best) return cleanRetailer(best)
  const host = (scan.hostname || '').split('.')[0] || ''
  return host ? host.charAt(0).toUpperCase() + host.slice(1) : ''
}

function pageDiscount(text) {
  const match = String(text || '').match(/(\d+(?:\.\d+)?)\s*%\s*(?:off|discount)/i)
  if (!match) return 0
  const value = Number(match[1])
  return value > 0 && value < 80 ? value : 0
}

function dollars(text) {
  return [...String(text || '').matchAll(/\$\s*(\d{1,4}(?:,\d{3})*(?:\.\d{2})?)/g)]
    .map((match) => parseMoney(match[1]))
    .filter((value) => value != null && value > 0 && value <= 2000)
}

function firstPin(text) {
  const match = String(text || '').match(/\b(?:pin|security\s*code|access\s*code)\s*[:#-]?\s*(\d{3,8})\b/i)
  return match ? match[1] : ''
}

function pushCard(cards, seen, card) {
  const code = compact(card.code)
  if (code && (!looksLikeCode(code) || seen.has(code))) return
  if (code) seen.add(code)
  cards.push({
    retailer: cleanRetailer(card.retailer),
    code,
    pin: looksLikePin(card.pin) ? compact(card.pin) : '',
    balance: card.balance > 0 ? money(card.balance) : 0
  })
}

export function parseGiftCards(scan) {
  const retailer = guessRetailer(scan)
  const discount = pageDiscount(haystack(scan))
  const cards = []
  const seen = new Set()
  const blob = haystack(scan)

  const labeled =
    /(?:card\s*(?:number|code|#|no\.?)|claim\s*code|redemption\s*code)\s*[:#-]?\s*([A-Z0-9][A-Z0-9 -]{7,30})/gi
  for (const match of blob.matchAll(labeled)) {
    if (!looksLikeCode(match[1])) continue
    const before = blob.slice(Math.max(0, match.index - 220), match.index)
    const after = blob.slice(match.index, match.index + match[0].length + 90)
    const nearby = dollars(before)
    const amount = nearby.length ? nearby[nearby.length - 1] : dollars(after)[0] || 0
    pushCard(cards, seen, { retailer, code: match[1], pin: firstPin(after), balance: amount })
  }

  for (const input of scan.inputs || []) {
    const label = input.label || ''
    if (CODE_RE.test(label) && looksLikeCode(input.value)) {
      pushCard(cards, seen, { retailer, code: input.value, pin: '', balance: 0 })
    }
  }

  for (const input of scan.inputs || []) {
    if (!PIN_RE.test(input.label || '') || !looksLikePin(input.value)) continue
    const open = cards.find((card) => card.code && !card.pin)
    if (open) open.pin = compact(input.value)
  }

  if (!cards.length && /gift\s*card|e-?gift/i.test(blob.slice(0, 4000))) {
    const loose = /\b([A-Z0-9]{4}(?:[ -][A-Z0-9]{4}){2,4})\b/gi
    for (const match of blob.matchAll(loose)) {
      if (!looksLikeCode(match[1])) continue
      const before = blob.slice(Math.max(0, match.index - 160), match.index)
      const after = blob.slice(match.index, match.index + match[0].length + 70)
      const nearby = dollars(before)
      pushCard(cards, seen, {
        retailer,
        code: match[1],
        pin: firstPin(after),
        balance: nearby.length ? nearby[nearby.length - 1] : 0
      })
    }
  }

  if (!cards.length) {
    const inputCodes = (scan.inputs || []).map((input) => input.value).filter(looksLikeCode)
    for (const code of inputCodes) pushCard(cards, seen, { retailer, code, pin: '', balance: 0 })
  }

  const amounts = [...new Set(dollars(blob).filter((value) => value >= 5))]
  const onlyAmount = amounts.length === 1 ? amounts[0] : 0
  for (const card of cards) {
    if (!card.balance && onlyAmount) card.balance = onlyAmount
    if (!card.retailer) card.retailer = retailer
  }

  if (!cards.length && /gift\s*card|e-?gift/i.test(`${scan.title}\n${(scan.headings || []).join('\n')}`)) {
    const qtyMatch = blob.match(/\b(\d{1,3})\s+(?:gift\s*cards|cards|egifts)\b/i)
    const qty = qtyMatch ? Math.min(50, Number(qtyMatch[1])) : 1
    const balance = onlyAmount || dollars(blob)[0] || 0
    for (let i = 0; i < qty; i += 1) {
      cards.push({ retailer, code: '', pin: '', balance, discount })
    }
  }

  return {
    retailer,
    discount,
    cards: cards.map((card) => ({ ...card, discount })),
    warning: cards.some((card) => !card.code)
      ? 'Some card numbers were not on the page. Fill them in, or reveal the codes and scan again.'
      : ''
  }
}

function walkJson(node, visit) {
  if (!node || typeof node !== 'object') return
  visit(node)
  if (Array.isArray(node)) node.forEach((item) => walkJson(item, visit))
  else Object.values(node).forEach((item) => walkJson(item, visit))
}

function skuFromName(name, index) {
  const slug = String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 18)
  return slug || `ITEM-${index + 1}`
}

function pickOrderNumber(text) {
  const pattern =
    /(?:order|confirmation|purchase)\s*(?:#|number|no\.?|id)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,})/gi
  for (const match of String(text || '').matchAll(pattern)) {
    if (/\d/.test(match[1])) return match[1]
  }
  return ''
}

function pickTracking(text) {
  const ups = String(text || '').match(/\b(1Z[0-9A-Z]{16})\b/i)
  if (ups) return ups[1].toUpperCase()
  const amazon = String(text || '').match(/\b(TBA\d{8,})\b/i)
  if (amazon) return amazon[1].toUpperCase()
  const usps = String(text || '').match(/\b([A-Z]{2}\d{9}US)\b/i)
  if (usps) return usps[1].toUpperCase()
  const labeled = String(text || '').match(/tracking\s*(?:#|number|no\.?)?\s*[:#]?\s*([A-Z0-9]{10,22})/i)
  return labeled?.[1] || ''
}

function pickDate(text) {
  const iso = String(text || '').match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const pretty = String(text || '').match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),\s+(20\d{2})\b/i
  )
  if (!pretty) return localToday()
  const date = new Date(`${pretty[1]} ${pretty[2]}, ${pretty[3]}`)
  if (!Number.isNaN(date.getTime())) {
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
  }
  return localToday()
}

function localToday() {
  const date = new Date()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function itemsFromText(text) {
  const items = []
  const lines = String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  let carriedQty = 0
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const qtyOnly = line.match(/^(?:qty|quantity)\s*[:x]?\s*(\d{1,3})$/i)
    if (qtyOnly) {
      carriedQty = Number(qtyOnly[1])
      continue
    }
    if (line.length < 6 || line.length > 140) continue
    if (/order\s*(?:number|#|no)|tracking|confirmation|subtotal|shipping|tax|total|gift\s*card|discount/i.test(line)) continue
    const next = lines[i + 1] || ''
    const bundle = /^(?:qty|quantity|\$)/i.test(next) ? `${line} ${next}` : line
    const qtyMatch = bundle.match(/\b(?:qty|quantity)\s*[:x]?\s*(\d{1,3})\b/i) || line.match(/\bx\s*(\d{1,3})\b/i)
    const price = dollars(bundle)[0]
    if (!price && !qtyMatch && !carriedQty) continue
    const name = line.replace(/\$\s*\d[\d,]*(?:\.\d{2})?/, '').replace(/\b(?:qty|quantity)\s*[:x]?\s*\d+\b/gi, '').trim()
    if (name.length < 4 || /^(qty|quantity)$/i.test(name)) continue
    items.push({
      name: name.slice(0, 120),
      quantity: qtyMatch ? Number(qtyMatch[1]) : carriedQty || 1,
      unitCost: price || 0
    })
    carriedQty = 0
  }
  const unique = []
  const seen = new Set()
  for (const item of items) {
    const key = `${item.name}|${item.quantity}|${item.unitCost}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(item)
    if (unique.length >= 20) break
  }
  return unique
}

function freightFromText(text) {
  const match = String(text || '').match(/(?:shipping|delivery|freight)\s*[:#]?\s*\$\s*(\d[\d,]*(?:\.\d{2})?)/i)
  return match ? parseMoney(match[1]) || 0 : 0
}

export function parseOrder(scan) {
  const blob = haystack(scan)
  let supplier = guessRetailer(scan)
  let orderNumber = ''
  let tracking = pickTracking(blob)
  const items = []

  for (const node of scan.jsonLd || []) {
    walkJson(node, (entry) => {
      const type = String(entry['@type'] || '')
      if (/order/i.test(type) && entry.orderNumber) orderNumber = String(entry.orderNumber)
      const seller = entry.seller?.name || entry.merchant?.name || entry.brand?.name
      if (seller && /order|offer|product/i.test(type + (entry['@type'] || ''))) supplier = String(seller)
      const offered = entry.itemOffered || entry.orderedItem
      const name = offered?.name || (type.toLowerCase() === 'product' ? entry.name : '')
      if (name && /order|offer|product/i.test(type)) {
        items.push({
          name: String(name).slice(0, 120),
          quantity: Number(entry.orderQuantity || offered?.orderQuantity || 1) || 1,
          unitCost: parseMoney(entry.price || offered?.offers?.price) || 0
        })
      }
    })
  }

  if (!orderNumber) orderNumber = pickOrderNumber(blob)
  const parsedItems = items.length ? items : itemsFromText(scan.text || '')
  const finalItems = parsedItems.length
    ? parsedItems
    : [
        {
          name: (scan.headings && scan.headings[0]) || scan.title || 'Order item',
          quantity: 1,
          unitCost: 0
        }
      ]

  return {
    supplier,
    orderNumber,
    reference: orderNumber || `ORD-${Date.now().toString().slice(-6)}`,
    orderedAt: pickDate(blob),
    tracking,
    freight: freightFromText(blob),
    url: scan.url || '',
    items: finalItems.map((item, index) => ({
      ...item,
      sku: skuFromName(item.name, index)
    })),
    warning: parsedItems.length ? '' : 'Line items were not obvious. Check the item name, quantity, and cost.'
  }
}

export function retailerSummary(cards) {
  const groups = new Map()
  for (const card of cards) {
    const name = card.retailer || 'Unknown retailer'
    const group = groups.get(name) || { retailer: name, quantity: 0, balance: 0 }
    group.quantity += 1
    group.balance = money(group.balance + (Number(card.balance) || 0))
    groups.set(name, group)
  }
  return [...groups.values()]
}
