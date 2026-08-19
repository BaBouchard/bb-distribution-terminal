import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import type {
  ActivityItem,
  CapitalEvent,
  DashboardData,
  Deal,
  DealInput,
  Product,
  ProductInput,
  Settings,
  Shipment,
  ShipmentInput,
  ShipmentStatus
} from '../shared/types'

let db: Database
let dbPath: string

type Params = SqlValue[]

function nowIso(): string {
  return new Date().toISOString()
}

function all<T>(sql: string, params: Params = []): T[] {
  const stmt = db.prepare(sql)
  stmt.bind(params)
  const rows: T[] = []
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T)
  }
  stmt.free()
  return rows
}

function get<T>(sql: string, params: Params = []): T | undefined {
  return all<T>(sql, params)[0]
}

function run(sql: string, params: Params = []): void {
  db.run(sql, params)
}

function lastId(): number {
  const result = db.exec('SELECT last_insert_rowid() AS id')
  return Number(result[0]?.values[0]?.[0] ?? 0)
}

function persist(): void {
  const data = Buffer.from(db.export())
  fs.writeFileSync(dbPath, data)
}

function wasmFile(): string {
  const candidates = [
    app.isPackaged ? path.join(process.resourcesPath, 'sql-wasm.wasm') : '',
    path.join(app.getAppPath(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm')
  ].filter(Boolean)
  const found = candidates.find((file) => fs.existsSync(file))
  return found || candidates[candidates.length - 1]
}

function log(kind: string, message: string): void {
  run('INSERT INTO activity (kind, message, created_at) VALUES (?, ?, ?)', [kind, message, nowIso()])
}

function capitalEvent(
  kind: string,
  availableDelta: number,
  workingDelta: number,
  note: string
): void {
  run(
    'INSERT INTO capital_events (kind, available_delta, working_delta, note, created_at) VALUES (?, ?, ?, ?, ?)',
    [kind, availableDelta, workingDelta, note, nowIso()]
  )
}

function mapProduct(row: Record<string, SqlValue>): Product {
  return {
    id: Number(row.id),
    sku: String(row.sku),
    name: String(row.name),
    category: String(row.category ?? ''),
    unitCost: Number(row.unit_cost),
    unitPrice: Number(row.unit_price),
    quantity: Number(row.quantity),
    location: String(row.location ?? ''),
    reorderPoint: Number(row.reorder_point),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  }
}

function mapDeal(row: Record<string, SqlValue>): Deal {
  return {
    id: Number(row.id),
    name: String(row.name),
    counterparty: String(row.counterparty ?? ''),
    capitalAllocated: Number(row.capital_allocated),
    expectedReturn: row.expected_return === null ? null : Number(row.expected_return),
    actualReturn: row.actual_return === null ? null : Number(row.actual_return),
    status: row.status === 'closed' ? 'closed' : 'open',
    notes: String(row.notes ?? ''),
    openedAt: String(row.opened_at),
    closedAt: row.closed_at === null ? null : String(row.closed_at)
  }
}

function shipmentWithItems(id: number): Shipment | undefined {
  const row = get<Record<string, SqlValue>>('SELECT * FROM shipments WHERE id = ?', [id])
  if (!row) return undefined
  const items = all<Record<string, SqlValue>>(
    'SELECT * FROM shipment_items WHERE shipment_id = ? ORDER BY id',
    [id]
  )
  const mappedItems = items.map((item) => ({
    id: Number(item.id),
    shipmentId: Number(item.shipment_id),
    productId: item.product_id === null ? null : Number(item.product_id),
    sku: String(item.sku),
    productName: String(item.product_name),
    quantity: Number(item.quantity),
    unitCost: Number(item.unit_cost)
  }))
  const merchandiseValue = mappedItems.reduce((sum, item) => sum + item.quantity * item.unitCost, 0)
  return {
    id: Number(row.id),
    reference: String(row.reference),
    supplier: String(row.supplier ?? ''),
    status: String(row.status) as ShipmentStatus,
    eta: row.eta === null ? null : String(row.eta),
    freightCost: Number(row.freight_cost),
    fundedDealId: row.funded_deal_id === null ? null : Number(row.funded_deal_id),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    receivedAt: row.received_at === null ? null : String(row.received_at),
    items: mappedItems,
    merchandiseValue
  }
}

function createSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      unit_cost REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 0,
      location TEXT NOT NULL DEFAULT '',
      reorder_point INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      counterparty TEXT NOT NULL DEFAULT '',
      capital_allocated REAL NOT NULL DEFAULT 0,
      expected_return REAL,
      actual_return REAL,
      status TEXT NOT NULL DEFAULT 'open',
      notes TEXT NOT NULL DEFAULT '',
      opened_at TEXT NOT NULL,
      closed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT NOT NULL,
      supplier TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ordered',
      eta TEXT,
      freight_cost REAL NOT NULL DEFAULT 0,
      funded_deal_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      received_at TEXT
    );
    CREATE TABLE IF NOT EXISTS shipment_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shipment_id INTEGER NOT NULL,
      product_id INTEGER,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_cost REAL NOT NULL,
      FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS capital_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      available_delta REAL NOT NULL,
      working_delta REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `)
}

function seed(): void {
  const stamped = nowIso()
  const daysFromNow = (days: number): string => {
    const date = new Date()
    date.setDate(date.getDate() + days)
    return date.toISOString().slice(0, 10)
  }

  run('INSERT INTO settings (key, value) VALUES (?, ?)', ['companyName', 'BB Distribution'])
  run('INSERT INTO settings (key, value) VALUES (?, ?)', ['currency', 'USD'])
  run('INSERT INTO settings (key, value) VALUES (?, ?)', ['seeded', '1'])

  capitalEvent('opening', 250000, 0, 'Opening cash position')
  log('capital', 'Opening cash position recorded: $250,000')

  const products: Array<[string, string, string, number, number, number, string, number]> = [
    ['BEV-2410', 'Sparkling Water 24pk', 'Beverages', 8.5, 14.99, 186, 'Aisle A / Bin 12', 48],
    ['BEV-1204', 'Cold Brew Concentrate 12ct', 'Beverages', 18.25, 29.5, 64, 'Aisle A / Bin 04', 24],
    ['SNK-0802', 'Kettle Chips Variety 8ct', 'Snacks', 11.4, 19.99, 210, 'Aisle B / Bin 02', 60],
    ['SNK-0611', 'Protein Bar Case 12ct', 'Snacks', 16.8, 27.0, 42, 'Aisle B / Bin 18', 36],
    ['HPC-0401', 'Hand Soap Pallet Wrap 4ct', 'Household', 9.15, 16.5, 128, 'Aisle C / Bin 01', 40],
    ['HPC-2208', 'Paper Towel Bundle 6ct', 'Household', 13.75, 22.0, 95, 'Aisle C / Bin 22', 32],
    ['FRZ-1519', 'Frozen Dumpling Case', 'Frozen', 22.4, 36.0, 38, 'Freezer 1', 20],
    ['DRY-3302', 'Organic Rice 20lb', 'Grocery', 14.1, 24.5, 74, 'Aisle D / Bin 07', 24]
  ]

  for (const product of products) {
    run(
      `INSERT INTO products (sku, name, category, unit_cost, unit_price, quantity, location, reorder_point, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
      [...product, stamped, stamped]
    )
  }

  run(
    `INSERT INTO deals (name, counterparty, capital_allocated, expected_return, actual_return, status, notes, opened_at, closed_at)
     VALUES (?, ?, ?, ?, NULL, 'open', ?, ?, NULL)`,
    [
      'Northeast beverage fill-in',
      'Hudson Valley Beverages',
      52000,
      63800,
      'Working capital parked against PO HV-8841. Expected turn 18 days.',
      stamped
    ]
  )
  const dealA = lastId()
  capitalEvent('deal_open', -52000, 52000, 'Allocated to Northeast beverage fill-in')
  log('deal', 'Opened deal: Northeast beverage fill-in ($52,000 working capital)')

  run(
    `INSERT INTO deals (name, counterparty, capital_allocated, expected_return, actual_return, status, notes, opened_at, closed_at)
     VALUES (?, ?, ?, ?, NULL, 'open', ?, ?, NULL)`,
    [
      'Club-store snack drop',
      'Peakline Snacks Co.',
      33500,
      41200,
      'Seasonal club pack. Inventory lands next week.',
      stamped
    ]
  )
  capitalEvent('deal_open', -33500, 33500, 'Allocated to Club-store snack drop')
  log('deal', 'Opened deal: Club-store snack drop ($33,500 working capital)')

  run(
    `INSERT INTO shipments (reference, supplier, status, eta, freight_cost, funded_deal_id, notes, created_at, received_at)
     VALUES (?, ?, 'in_transit', ?, 1840, ?, 'On the water / truck 4412.', ?, NULL)`,
    ['INB-1042', 'Hudson Valley Beverages', daysFromNow(3), dealA, stamped]
  )
  const shipA = lastId()
  run(
    `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost) VALUES (?, 1, 'BEV-2410', 'Sparkling Water 24pk', 240, 8.35)`,
    [shipA]
  )
  run(
    `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost) VALUES (?, 2, 'BEV-1204', 'Cold Brew Concentrate 12ct', 96, 17.9)`,
    [shipA]
  )
  log('shipment', 'Inbound INB-1042 in transit from Hudson Valley Beverages')

  run(
    `INSERT INTO shipments (reference, supplier, status, eta, freight_cost, funded_deal_id, notes, created_at, received_at)
     VALUES (?, ?, 'ordered', ?, 960, NULL, 'Paid from available cash on receipt.', ?, NULL)`,
    ['INB-1048', 'Northline Frozen Foods', daysFromNow(9), stamped]
  )
  const shipB = lastId()
  run(
    `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost) VALUES (?, 7, 'FRZ-1519', 'Frozen Dumpling Case', 80, 21.75)`,
    [shipB]
  )
  log('shipment', 'Inbound INB-1048 ordered from Northline Frozen Foods')

  run(
    `INSERT INTO shipments (reference, supplier, status, eta, freight_cost, funded_deal_id, notes, created_at, received_at)
     VALUES (?, ?, 'arrived', ?, 640, NULL, 'At dock. Awaiting count.', ?, NULL)`,
    ['INB-1039', 'Cedar Household Supply', daysFromNow(0), stamped]
  )
  const shipC = lastId()
  run(
    `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost) VALUES (?, 5, 'HPC-0401', 'Hand Soap Pallet Wrap 4ct', 60, 9.05)`,
    [shipC]
  )
  run(
    `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost) VALUES (?, 6, 'HPC-2208', 'Paper Towel Bundle 6ct', 48, 13.4)`,
    [shipC]
  )
  log('shipment', 'Inbound INB-1039 arrived from Cedar Household Supply')
}

export async function initDatabase(): Promise<void> {
  const SQL = await initSqlJs({
    locateFile: () => wasmFile()
  })
  dbPath = path.join(app.getPath('userData'), 'bb-terminal.sqlite')
  if (fs.existsSync(dbPath)) {
    const file = fs.readFileSync(dbPath)
    db = new SQL.Database(file)
    createSchema()
  } else {
    db = new SQL.Database()
    createSchema()
    seed()
    persist()
  }
}

export function getSettings(): Settings {
  const rows = all<{ key: string; value: string }>('SELECT key, value FROM settings')
  const map = Object.fromEntries(rows.map((row) => [row.key, row.value]))
  return {
    companyName: map.companyName || 'BB Distribution',
    currency: map.currency || 'USD'
  }
}

export function saveSettings(settings: Settings): void {
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['companyName', settings.companyName])
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['currency', settings.currency])
  persist()
}

export function getDashboard(): DashboardData {
  const capital = get<{ available: number; working: number }>(
    `SELECT
      COALESCE(SUM(available_delta), 0) as available,
      COALESCE(SUM(working_delta), 0) as working
     FROM capital_events`
  ) || { available: 0, working: 0 }

  const inventory = get<{ units: number; value: number; skus: number; low: number }>(
    `SELECT
      COALESCE(SUM(quantity), 0) as units,
      COALESCE(SUM(quantity * unit_cost), 0) as value,
      COUNT(*) as skus,
      SUM(CASE WHEN quantity <= reorder_point THEN 1 ELSE 0 END) as low
     FROM products`
  ) || { units: 0, value: 0, skus: 0, low: 0 }

  const inbound = get<{ count: number; units: number; value: number }>(
    `SELECT
      COUNT(DISTINCT s.id) as count,
      COALESCE(SUM(i.quantity), 0) as units,
      COALESCE(SUM(i.quantity * i.unit_cost), 0) + COALESCE((
        SELECT SUM(freight_cost) FROM shipments WHERE status IN ('ordered','in_transit','arrived')
      ), 0) as value
     FROM shipments s
     LEFT JOIN shipment_items i ON i.shipment_id = s.id
     WHERE s.status IN ('ordered','in_transit','arrived')`
  ) || { count: 0, units: 0, value: 0 }

  const openDeals = get<{ n: number }>('SELECT COUNT(*) as n FROM deals WHERE status = ?', ['open'])?.n ?? 0

  const inventoryByCategory = all<{ category: string; value: number; units: number }>(
    `SELECT category, SUM(quantity * unit_cost) as value, SUM(quantity) as units
     FROM products GROUP BY category ORDER BY value DESC`
  )

  const inboundByStatus = all<{ status: string; count: number }>(
    `SELECT status, COUNT(*) as count FROM shipments
     WHERE status IN ('ordered','in_transit','arrived')
     GROUP BY status`
  )

  const recentActivity = all<ActivityItem>(
    'SELECT id, kind, message, created_at as createdAt FROM activity ORDER BY id DESC LIMIT 8'
  )

  return {
    availableCapital: Number(capital.available),
    workingCapital: Number(capital.working),
    totalCapital: Number(capital.available) + Number(capital.working),
    inventoryUnits: Number(inventory.units),
    inventoryValue: Number(inventory.value),
    inventorySkus: Number(inventory.skus),
    inboundCount: Number(inbound.count),
    inboundUnits: Number(inbound.units),
    inboundValue: Number(inbound.value),
    openDeals: Number(openDeals),
    lowStockCount: Number(inventory.low),
    recentActivity,
    inventoryByCategory,
    inboundByStatus
  }
}

export function listProducts(): Product[] {
  return all<Record<string, SqlValue>>('SELECT * FROM products ORDER BY name').map(mapProduct)
}

export function upsertProduct(input: ProductInput, id?: number): void {
  const stamped = nowIso()
  if (id) {
    run(
      `UPDATE products SET sku=?, name=?, category=?, unit_cost=?, unit_price=?, quantity=?, location=?, reorder_point=?, notes=?, updated_at=? WHERE id=?`,
      [
        input.sku.trim(),
        input.name.trim(),
        input.category.trim(),
        input.unitCost,
        input.unitPrice,
        input.quantity,
        input.location.trim(),
        input.reorderPoint,
        input.notes.trim(),
        stamped,
        id
      ]
    )
    log('inventory', `Updated product ${input.sku}`)
  } else {
    run(
      `INSERT INTO products (sku, name, category, unit_cost, unit_price, quantity, location, reorder_point, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.sku.trim(),
        input.name.trim(),
        input.category.trim(),
        input.unitCost,
        input.unitPrice,
        input.quantity,
        input.location.trim(),
        input.reorderPoint,
        input.notes.trim(),
        stamped,
        stamped
      ]
    )
    log('inventory', `Added product ${input.sku} — ${input.name}`)
  }
  persist()
}

export function deleteProduct(id: number): void {
  const product = get<{ sku: string }>('SELECT sku FROM products WHERE id = ?', [id])
  run('DELETE FROM products WHERE id = ?', [id])
  if (product) log('inventory', `Removed product ${product.sku}`)
  persist()
}

export function adjustStock(id: number, delta: number, note: string): void {
  const product = get<Record<string, SqlValue>>('SELECT * FROM products WHERE id = ?', [id])
  if (!product) throw new Error('Product not found')
  const next = Number(product.quantity) + delta
  if (next < 0) throw new Error('Quantity cannot go below zero')
  run('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?', [next, nowIso(), id])
  log('inventory', `Adjusted ${product.sku} by ${delta > 0 ? '+' : ''}${delta}. ${note}`.trim())
  persist()
}

export function recordSale(id: number, quantity: number, unitPrice: number): void {
  const product = get<Record<string, SqlValue>>('SELECT * FROM products WHERE id = ?', [id])
  if (!product) throw new Error('Product not found')
  if (quantity <= 0) throw new Error('Quantity must be greater than zero')
  if (Number(product.quantity) < quantity) throw new Error('Not enough on-hand inventory')
  const proceeds = quantity * unitPrice
  run('UPDATE products SET quantity = quantity - ?, updated_at = ? WHERE id = ?', [quantity, nowIso(), id])
  capitalEvent('sale', proceeds, 0, `Sale of ${quantity} × ${product.sku}`)
  log('sale', `Sold ${quantity} × ${product.sku} for $${proceeds.toFixed(2)}`)
  persist()
}

export function listShipments(): Shipment[] {
  const ids = all<{ id: number }>('SELECT id FROM shipments ORDER BY id DESC')
  return ids.map((row) => shipmentWithItems(row.id)!).filter(Boolean)
}

export function createShipment(input: ShipmentInput): void {
  if (!input.reference.trim()) throw new Error('Reference is required')
  if (!input.items.length) throw new Error('Add at least one line item')
  const stamped = nowIso()
  run(
    `INSERT INTO shipments (reference, supplier, status, eta, freight_cost, funded_deal_id, notes, created_at, received_at)
     VALUES (?, ?, 'ordered', ?, ?, ?, ?, ?, NULL)`,
    [
      input.reference.trim(),
      input.supplier.trim(),
      input.eta || null,
      input.freightCost || 0,
      input.fundedDealId,
      input.notes.trim(),
      stamped
    ]
  )
  const id = lastId()
  for (const item of input.items) {
    run(
      `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, item.productId ?? null, item.sku.trim(), item.productName.trim(), item.quantity, item.unitCost]
    )
  }
  log('shipment', `Created inbound ${input.reference.trim()} from ${input.supplier.trim() || 'supplier'}`)
  persist()
}

export function updateShipmentStatus(id: number, status: ShipmentStatus): void {
  const shipment = shipmentWithItems(id)
  if (!shipment) throw new Error('Shipment not found')
  if (shipment.status === 'received' || shipment.status === 'cancelled') {
    throw new Error('This shipment can no longer change status')
  }
  if (status === 'received') {
    receiveShipment(id)
    return
  }
  run('UPDATE shipments SET status = ? WHERE id = ?', [status, id])
  log('shipment', `Inbound ${shipment.reference} marked ${status.replace('_', ' ')}`)
  persist()
}

export function receiveShipment(id: number): void {
  const shipment = shipmentWithItems(id)
  if (!shipment) throw new Error('Shipment not found')
  if (shipment.status === 'received') throw new Error('Already received')
  if (shipment.status === 'cancelled') throw new Error('Cancelled shipments cannot be received')

  const stamped = nowIso()
  for (const item of shipment.items) {
    const existing = get<Record<string, SqlValue>>('SELECT * FROM products WHERE sku = ?', [item.sku])
    if (existing) {
      const oldQty = Number(existing.quantity)
      const oldCost = Number(existing.unit_cost)
      const newQty = oldQty + item.quantity
      const blended = newQty === 0 ? item.unitCost : (oldQty * oldCost + item.quantity * item.unitCost) / newQty
      run(
        'UPDATE products SET quantity = ?, unit_cost = ?, updated_at = ? WHERE id = ?',
        [newQty, blended, stamped, Number(existing.id)]
      )
    } else {
      run(
        `INSERT INTO products (sku, name, category, unit_cost, unit_price, quantity, location, reorder_point, notes, created_at, updated_at)
         VALUES (?, ?, 'Uncategorized', ?, 0, ?, '', 0, 'Created from inbound receipt', ?, ?)`,
        [item.sku, item.productName, item.unitCost, item.quantity, stamped, stamped]
      )
    }
  }

  const landed = shipment.merchandiseValue + shipment.freightCost
  if (!shipment.fundedDealId && landed > 0) {
    capitalEvent('purchase', -landed, 0, `Received ${shipment.reference} — inventory purchase`)
  } else if (shipment.fundedDealId) {
    log('capital', `Inbound ${shipment.reference} received against deal #${shipment.fundedDealId} (no cash draw)`)
  }

  run("UPDATE shipments SET status = 'received', received_at = ? WHERE id = ?", [stamped, id])
  log('shipment', `Received inbound ${shipment.reference} into inventory`)
  persist()
}

export function listDeals(): Deal[] {
  return all<Record<string, SqlValue>>('SELECT * FROM deals ORDER BY id DESC').map(mapDeal)
}

export function openDeal(input: DealInput): void {
  if (!input.name.trim()) throw new Error('Deal name is required')
  if (input.capitalAllocated <= 0) throw new Error('Allocation must be greater than zero')
  const available =
    get<{ n: number }>('SELECT COALESCE(SUM(available_delta), 0) as n FROM capital_events')?.n ?? 0
  if (input.capitalAllocated > Number(available)) {
    throw new Error('Not enough available capital to fund this deal')
  }
  const stamped = nowIso()
  run(
    `INSERT INTO deals (name, counterparty, capital_allocated, expected_return, actual_return, status, notes, opened_at, closed_at)
     VALUES (?, ?, ?, ?, NULL, 'open', ?, ?, NULL)`,
    [
      input.name.trim(),
      input.counterparty.trim(),
      input.capitalAllocated,
      input.expectedReturn,
      input.notes.trim(),
      stamped
    ]
  )
  capitalEvent('deal_open', -input.capitalAllocated, input.capitalAllocated, `Opened deal ${input.name.trim()}`)
  log('deal', `Opened deal: ${input.name.trim()} ($${input.capitalAllocated.toLocaleString()} working capital)`)
  persist()
}

export function closeDeal(id: number, actualReturn: number): void {
  const deal = get<Record<string, SqlValue>>('SELECT * FROM deals WHERE id = ?', [id])
  if (!deal) throw new Error('Deal not found')
  if (String(deal.status) === 'closed') throw new Error('Deal already closed')
  const allocated = Number(deal.capital_allocated)
  run(
    "UPDATE deals SET status = 'closed', actual_return = ?, closed_at = ? WHERE id = ?",
    [actualReturn, nowIso(), id]
  )
  capitalEvent('deal_close', actualReturn, -allocated, `Closed deal ${deal.name}`)
  const pnl = actualReturn - allocated
  log(
    'deal',
    `Closed deal: ${deal.name}. Return $${actualReturn.toLocaleString()} (${pnl >= 0 ? '+' : ''}${pnl.toLocaleString()} vs allocated)`
  )
  persist()
}

export function listCapitalEvents(): CapitalEvent[] {
  return all<Record<string, SqlValue>>(
    'SELECT id, kind, available_delta as availableDelta, working_delta as workingDelta, note, created_at as createdAt FROM capital_events ORDER BY id DESC'
  ).map((row) => ({
    id: Number(row.id),
    kind: String(row.kind),
    availableDelta: Number(row.availableDelta),
    workingDelta: Number(row.workingDelta),
    note: String(row.note),
    createdAt: String(row.createdAt)
  }))
}

export function deposit(amount: number, note: string): void {
  if (amount <= 0) throw new Error('Amount must be greater than zero')
  capitalEvent('deposit', amount, 0, note.trim() || 'Cash deposit')
  log('capital', `Deposited $${amount.toLocaleString()}`)
  persist()
}

export function withdraw(amount: number, note: string): void {
  if (amount <= 0) throw new Error('Amount must be greater than zero')
  const available =
    get<{ n: number }>('SELECT COALESCE(SUM(available_delta), 0) as n FROM capital_events')?.n ?? 0
  if (amount > Number(available)) throw new Error('Not enough available capital')
  capitalEvent('withdrawal', -amount, 0, note.trim() || 'Cash withdrawal')
  log('capital', `Withdrew $${amount.toLocaleString()}`)
  persist()
}

export function getDbPath(): string {
  return dbPath
}
