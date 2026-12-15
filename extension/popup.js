import { parseGiftCards, parseOrder, retailerSummary } from './parse.js'

const LOCAL = {
  api: 'http://127.0.0.1:3847',
  dashboard: 'http://localhost:5173'
}
const HOSTED = {
  api: 'https://bb-distribution-terminal-production.up.railway.app',
  dashboard: 'https://bb-distribution-terminal-production.up.railway.app'
}

const app = document.querySelector('#app')
const statusEl = document.querySelector('#status')
const targetEl = document.querySelector('#target')
const openEl = document.querySelector('#open')

let target = 'local'
let busy = false

function endpoints() {
  return target === 'hosted' ? HOSTED : LOCAL
}

function extensionReady() {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage && chrome.tabs && chrome.scripting)
}

async function loadTarget() {
  if (!extensionReady()) return
  const stored = await chrome.storage.local.get('target')
  target = stored.target === 'hosted' ? 'hosted' : 'local'
  targetEl.value = target
}

async function rpc(method, args = []) {
  const response = await fetch(`${endpoints().api}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, args })
  })
  if (!response.ok) throw new Error('The terminal did not accept the save')
  const result = await response.json()
  if (!result.ok) throw new Error(result.error || 'The terminal rejected the save')
  return result
}

async function checkConnection() {
  statusEl.textContent = 'Checking'
  statusEl.className = 'status'
  try {
    const response = await fetch(`${endpoints().api}/health`)
    if (!response.ok) throw new Error('down')
    statusEl.textContent = 'Connected'
    statusEl.className = 'status on'
    return true
  } catch {
    statusEl.textContent = 'Offline'
    statusEl.className = 'status off'
    return false
  }
}

async function scanPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id || !tab.url || /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) {
    throw new Error('Open the order page in this tab, then try again.')
  }
  const target = { tabId: tab.id, allFrames: true }
  let results = []
  try {
    await chrome.scripting.executeScript({ target, files: ['scan.js'] })
    results = await chrome.scripting.executeScript({
      target,
      func: () => (window.__bbScan ? window.__bbScan() : null)
    })
  } catch {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['scan.js'] })
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (window.__bbScan ? window.__bbScan() : null)
    })
  }
  const scans = results.map((item) => item.result).filter(Boolean)
  if (!scans.length) throw new Error('The page could not be read.')
  const [primary] = scans
  return {
    ...primary,
    headings: scans.flatMap((scan) => scan.headings || []).slice(0, 20),
    text: scans.map((scan) => scan.text || '').join('\n\n'),
    hidden: scans.flatMap((scan) => scan.hidden || []),
    inputs: scans.flatMap((scan) => scan.inputs || []).slice(0, 300),
    jsonLd: scans.flatMap((scan) => scan.jsonLd || []).slice(0, 20),
    blocks: scans.flatMap((scan) => scan.blocks || []).slice(0, 200)
  }
}

function field(value, attrs) {
  const input = document.createElement('input')
  input.value = value ?? ''
  Object.entries(attrs).forEach(([key, attr]) => input.setAttribute(key, attr))
  return input
}

function home() {
  app.replaceChildren()
  const wrap = document.createElement('div')
  wrap.className = 'actions'
  wrap.innerHTML = `
    <button class="btn" id="gift" type="button">
      <strong>Add gift cards</strong>
      <span>Read this page and stage the cards it finds.</span>
    </button>
    <button class="btn" id="order" type="button">
      <strong>Add order</strong>
      <span>Read the order number, retailer, items, and tracking.</span>
    </button>
  `
  app.append(wrap)
  wrap.querySelector('#gift').onclick = () => void runScan('gift')
  wrap.querySelector('#order').onclick = () => void runScan('order')
}

function showMessage(text, isError) {
  app.replaceChildren()
  const p = document.createElement('p')
  p.className = isError ? 'error' : 'note'
  p.textContent = text
  const back = document.createElement('button')
  back.className = 'btn'
  back.type = 'button'
  back.textContent = 'Back'
  back.onclick = home
  app.append(p, back)
}

async function runScan(kind) {
  if (busy) return
  if (!extensionReady()) {
    showMessage('Open this from the Chrome extension icon while the order page is the current tab.', true)
    return
  }
  busy = true
  showMessage(kind === 'gift' ? 'Reading the page, including anything below the fold…' : 'Reading this order…', false)
  try {
    const scan = await scanPage()
    if (kind === 'gift') renderGift(parseGiftCards(scan))
    else renderOrder(parseOrder(scan))
  } catch (error) {
    showMessage(error instanceof Error ? error.message : 'The page could not be read.', true)
  } finally {
    busy = false
  }
}

function renderGift(draft) {
  const cards = draft.cards.length
    ? draft.cards
    : [{ retailer: draft.retailer, code: '', pin: '', balance: 0, discount: draft.discount }]
  app.replaceChildren()

  const summary = document.createElement('div')
  summary.className = 'summary'
  const qty = document.createElement('div')
  qty.className = 'qty'
  const detail = document.createElement('div')
  detail.className = 'hint'
  summary.append(qty, detail)
  if (draft.warning) {
    const note = document.createElement('p')
    note.className = 'note'
    note.textContent = draft.warning
    summary.append(note)
  }

  const discount = field(String(draft.discount || 0), { type: 'number', min: '0', step: '0.1', 'aria-label': 'Discount percent' })
  const discountRow = document.createElement('label')
  discountRow.className = 'note'
  discountRow.append('Discount % ', discount)
  summary.append(discountRow)

  const list = document.createElement('div')
  const rows = []

  function paint() {
    const live = rows.map((row) => row.read())
    const groups = retailerSummary(live)
    qty.textContent = `${live.length} gift card${live.length === 1 ? '' : 's'}`
    detail.textContent = groups.length
      ? groups.map((group) => `${group.retailer} · ${group.quantity} · $${group.balance.toFixed(2)}`).join('  ·  ')
      : 'Nothing picked up yet'
  }

  function addRow(card) {
    const box = document.createElement('div')
    box.className = 'card'
    const retailer = field(card.retailer, { 'aria-label': 'Retailer' })
    const balance = field(card.balance ? String(card.balance) : '', { type: 'number', min: '0', step: '0.01', 'aria-label': 'Balance' })
    const remove = document.createElement('button')
    remove.className = 'ghost'
    remove.type = 'button'
    remove.textContent = 'Remove'
    const top = document.createElement('div')
    top.className = 'row'
    top.append(retailer, balance, remove)
    const code = field(card.code, { 'aria-label': 'Card number', placeholder: 'Card number' })
    const pin = field(card.pin, { 'aria-label': 'PIN', placeholder: 'PIN' })
    const bottom = document.createElement('div')
    bottom.className = 'row two'
    bottom.append(code, pin)
    box.append(top, bottom)
    const entry = {
      read: () => ({
        retailer: retailer.value.trim(),
        balance: Number(balance.value) || 0,
        code: code.value.trim(),
        pin: pin.value.trim()
      })
    }
    rows.push(entry)
    remove.onclick = () => {
      box.remove()
      rows.splice(rows.indexOf(entry), 1)
      paint()
    }
    ;[retailer, balance, code, pin].forEach((input) => input.addEventListener('input', paint))
    list.append(box)
  }

  cards.forEach(addRow)

  const error = document.createElement('p')
  error.className = 'error'
  const save = document.createElement('button')
  save.className = 'btn primary'
  save.type = 'button'
  save.textContent = 'Add to terminal'
  const back = document.createElement('button')
  back.className = 'link'
  back.type = 'button'
  back.textContent = 'Back'
  back.onclick = home

  save.onclick = async () => {
    const live = rows.map((row) => row.read()).filter((card) => card.retailer)
    if (!live.length) {
      error.textContent = 'Add at least one card with a retailer.'
      return
    }
    save.disabled = true
    error.textContent = ''
    const today = new Date().toISOString().slice(0, 10)
    try {
      for (const card of live) {
        await rpc('giftCards:upsert', [
          {
            accountId: 0,
            retailer: card.retailer,
            code: card.code,
            pin: card.pin,
            balance: card.balance,
            faceValue: card.balance || null,
            discountPercent: Number(discount.value) || 0,
            purchasedAt: today,
            expiresAt: '',
            status: 'active',
            notes: 'Added from the browser extension'
          }
        ])
      }
      showMessage(`${live.length} gift card${live.length === 1 ? '' : 's'} added to the terminal.`, false)
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : 'Could not add the gift cards.'
      save.disabled = false
    }
  }

  app.append(summary, list, error, save, back)
  paint()
}

function renderOrder(draft) {
  app.replaceChildren()
  const summary = document.createElement('div')
  summary.className = 'summary'
  summary.innerHTML = `<div class="qty">${draft.items.length} item${draft.items.length === 1 ? '' : 's'}</div>`
  if (draft.warning) {
    const note = document.createElement('p')
    note.className = 'note'
    note.textContent = draft.warning
    summary.append(note)
  }

  const supplier = field(draft.supplier, { 'aria-label': 'Retailer', placeholder: 'Retailer' })
  const orderNumber = field(draft.orderNumber, { 'aria-label': 'Order number', placeholder: 'Order number' })
  const tracking = field(draft.tracking, { 'aria-label': 'Tracking number', placeholder: 'Tracking number' })
  const freight = field(draft.freight ? String(draft.freight) : '', {
    type: 'number',
    min: '0',
    step: '0.01',
    'aria-label': 'Shipping',
    placeholder: 'Shipping'
  })

  const shipLabel = document.createElement('label')
  shipLabel.className = 'note'
  shipLabel.append('Shipping ', freight)
  const meta = document.createElement('div')
  meta.className = 'card'
  meta.append(supplier, orderNumber, tracking, shipLabel)

  const list = document.createElement('div')
  const rows = []
  draft.items.forEach((item) => {
    const box = document.createElement('div')
    box.className = 'card'
    const name = field(item.name, { 'aria-label': 'Item', placeholder: 'Item' })
    const qty = field(String(item.quantity || 1), { type: 'number', min: '1', step: '1', 'aria-label': 'Quantity' })
    const cost = field(item.unitCost ? String(item.unitCost) : '', {
      type: 'number',
      min: '0',
      step: '0.01',
      'aria-label': 'Unit cost',
      placeholder: 'Unit cost'
    })
    const line = document.createElement('div')
    line.className = 'row two'
    line.append(qty, cost)
    box.append(name, line)
    rows.push({
      read: () => ({
        name: name.value.trim(),
        quantity: Number(qty.value) || 1,
        unitCost: Number(cost.value) || 0,
        sku: item.sku
      })
    })
    list.append(box)
  })

  const error = document.createElement('p')
  error.className = 'error'
  const save = document.createElement('button')
  save.className = 'btn primary'
  save.type = 'button'
  save.textContent = 'Add to terminal'
  const back = document.createElement('button')
  back.className = 'link'
  back.type = 'button'
  back.textContent = 'Back'
  back.onclick = home

  save.onclick = async () => {
    const items = rows.map((row) => row.read()).filter((item) => item.name)
    if (!supplier.value.trim() || !items.length) {
      error.textContent = 'A retailer and at least one item are required.'
      return
    }
    save.disabled = true
    error.textContent = ''
    try {
      await rpc('orders:create', [
        {
          reference: draft.reference,
          supplier: supplier.value.trim(),
          vendorOrderNumber: orderNumber.value.trim(),
          orderedAt: draft.orderedAt,
          eta: '',
          freightCost: Number(freight.value) || 0,
          fundedDealId: null,
          fundedAccountId: null,
          trackingNumber: tracking.value.trim(),
          confirmationUrl: draft.url,
          notes: 'Added from the browser extension',
          items: items.map((item, index) => ({
            sku: item.sku || `ITEM-${index + 1}`,
            productName: item.name,
            quantity: item.quantity,
            unitCost: item.unitCost
          }))
        }
      ])
      showMessage(`Order ${orderNumber.value.trim() || draft.reference} added to the terminal.`, false)
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : 'Could not add the order.'
      save.disabled = false
    }
  }

  app.append(summary, meta, list, error, save, back)
}

targetEl.addEventListener('change', async () => {
  target = targetEl.value === 'hosted' ? 'hosted' : 'local'
  if (extensionReady()) await chrome.storage.local.set({ target })
  void checkConnection()
})

openEl.addEventListener('click', () => {
  const url = endpoints().dashboard
  if (extensionReady()) chrome.tabs.create({ url })
  else window.open(url, '_blank')
})

await loadTarget()
home()
void checkConnection()
