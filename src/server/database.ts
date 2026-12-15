import fs from 'node:fs'
import path from 'node:path'
import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import type {
  ActivityItem,
  CapitalAccount,
  CapitalAccountInput,
  CapitalEvent,
  CapitalKind,
  DashboardData,
  Deal,
  DealInput,
  GiftCard,
  GiftCardInput,
  GiftCardOrderGroup,
  GiftCardOrderGroupStatus,
  GiftCardStatus,
  InventoryUnit,
  InventoryUnitInput,
  Order,
  OrderInput,
  OrderStatus,
  Product,
  ProductInput,
  Settings,
  ShipmentPin,
  TrackingUpdate
} from '../shared/types'
import { detectCarrier } from '../shared/carrier'
import { computeGiftCardGroupDiscount, giftCardGroupFaceTotal } from '../shared/gift-card-groups'

let db: Database
let dbPath: string
let userDataDir = ''

export function configureDatabase(config: { userDataDir: string; wasmPath?: string }): void {
  userDataDir = config.userDataDir
  if (config.wasmPath) wasmOverride = config.wasmPath
}

let wasmOverride: string | undefined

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
    wasmOverride,
    path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm')
  ].filter(Boolean) as string[]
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
  note: string,
  accountId: number | null = null
): void {
  run(
    'INSERT INTO capital_events (kind, account_id, available_delta, working_delta, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [kind, accountId, availableDelta, workingDelta, note, nowIso()]
  )
}

function columnExists(table: string, column: string): boolean {
  return all<{ name: string }>(`PRAGMA table_info(${table})`).some((row) => row.name === column)
}

function ensureColumn(table: string, column: string, spec: string): void {
  if (!columnExists(table, column)) {
    db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${spec}`)
  }
}

function mapProduct(row: Record<string, SqlValue>): Product {
  const quantity = Number(row.quantity)
  const unitCost = Number(row.unit_cost)
  const unitPrice = Number(row.unit_price)
  const totalCost =
    row.total_cost === null || row.total_cost === undefined
      ? quantity * unitCost
      : Number(row.total_cost)
  return {
    id: Number(row.id),
    sku: String(row.sku),
    name: String(row.name),
    category: String(row.category ?? ''),
    unitCost,
    unitPrice,
    quantity,
    totalCost,
    totalPrice: quantity * unitPrice,
    location: String(row.location ?? ''),
    reorderPoint: Number(row.reorder_point),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  }
}

function mapInventoryUnit(row: Record<string, SqlValue>): InventoryUnit {
  return {
    id: Number(row.id),
    productId: Number(row.product_id),
    unitCost: Number(row.unit_cost),
    notes: String(row.notes ?? ''),
    sourceOrderId:
      row.source_order_id === null || row.source_order_id === undefined
        ? null
        : Number(row.source_order_id),
    createdAt: String(row.created_at)
  }
}

function syncProductFromUnits(productId: number): void {
  const stats = get<{ qty: number; total: number }>(
    `SELECT COALESCE(COUNT(*), 0) as qty, COALESCE(SUM(unit_cost), 0) as total
     FROM inventory_units WHERE product_id = ?`,
    [productId]
  )
  const qty = Number(stats?.qty ?? 0)
  const total = Number(stats?.total ?? 0)
  const avg = qty > 0 ? total / qty : 0
  run('UPDATE products SET quantity = ?, unit_cost = ?, updated_at = ? WHERE id = ?', [
    qty,
    avg,
    nowIso(),
    productId
  ])
}

function insertInventoryUnits(
  productId: number,
  quantity: number,
  unitCost: number,
  notes: string,
  sourceOrderId: number | null
): void {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('Quantity must be a positive whole number')
  }
  if (!Number.isFinite(unitCost) || unitCost < 0) {
    throw new Error('Unit cost must be zero or more')
  }
  const stamped = nowIso()
  const note = notes.trim()
  for (let i = 0; i < quantity; i += 1) {
    run(
      `INSERT INTO inventory_units (product_id, unit_cost, notes, source_order_id, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [productId, unitCost, note, sourceOrderId, stamped]
    )
  }
  syncProductFromUnits(productId)
}

function mapAccount(row: Record<string, SqlValue>): CapitalAccount {
  return {
    id: Number(row.id),
    name: String(row.name),
    kind: String(row.kind) as CapitalKind,
    available: Number(row.available),
    creditLimit: row.credit_limit === null || row.credit_limit === undefined ? null : Number(row.credit_limit),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  }
}

function mapGiftCard(row: Record<string, SqlValue>): GiftCard {
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    retailer: String(row.retailer ?? ''),
    code: String(row.code ?? ''),
    pin: String(row.pin ?? ''),
    balance: Number(row.balance),
    faceValue: row.face_value === null || row.face_value === undefined ? null : Number(row.face_value),
    discountPercent: Number(row.discount_percent ?? 0),
    orderGroupId:
      row.order_group_id === null || row.order_group_id === undefined ? null : Number(row.order_group_id),
    purchasedAt: row.purchased_at === null || row.purchased_at === undefined ? null : String(row.purchased_at),
    expiresAt: row.expires_at === null || row.expires_at === undefined ? null : String(row.expires_at),
    status: String(row.status ?? 'active') as GiftCardStatus,
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  }
}

function giftCardCount(accountId: number): number {
  return Number(
    get<{ n: number }>('SELECT COUNT(*) as n FROM gift_cards WHERE account_id = ?', [accountId])?.n ?? 0
  )
}

function activeGiftCardTotal(accountId: number): number {
  return Number(
    get<{ n: number }>(
      `SELECT COALESCE(SUM(balance), 0) as n FROM gift_cards
       WHERE account_id = ? AND status = 'active'`,
      [accountId]
    )?.n ?? 0
  )
}

function syncGiftCardAccountBalance(accountId: number): void {
  const account = get<Record<string, SqlValue>>('SELECT * FROM capital_accounts WHERE id = ?', [accountId])
  if (!account) throw new Error('Capital source not found')
  if (String(account.kind) !== 'gift_card') return
  const next = activeGiftCardTotal(accountId)
  const current = Number(account.available)
  const delta = next - current
  if (delta === 0) {
    run('UPDATE capital_accounts SET updated_at = ? WHERE id = ?', [nowIso(), accountId])
    return
  }
  run('UPDATE capital_accounts SET available = ?, updated_at = ? WHERE id = ?', [next, nowIso(), accountId])
  capitalEvent('gift_card_sync', delta, 0, 'Synced gift card balances', accountId)
}

function ensureGiftCardAccount(): number {
  const existing = get<{ id: number }>(
    "SELECT id FROM capital_accounts WHERE kind = 'gift_card' ORDER BY id LIMIT 1"
  )
  if (existing) return Number(existing.id)
  const stamped = nowIso()
  run(
    `INSERT INTO capital_accounts (name, kind, available, credit_limit, notes, created_at, updated_at)
     VALUES ('Gift cards', 'gift_card', 0, NULL, '', ?, ?)`,
    [stamped, stamped]
  )
  return lastId()
}

function requireGiftCardAccount(accountId: number): CapitalAccount {
  const account = get<Record<string, SqlValue>>('SELECT * FROM capital_accounts WHERE id = ?', [accountId])
  if (!account) throw new Error('Capital source not found')
  const mapped = mapAccount(account)
  if (mapped.kind !== 'gift_card') throw new Error('Pick a gift card capital source')
  return mapped
}

function normalizeGiftCardStatus(status: GiftCardStatus, balance: number, expiresAt: string | null): GiftCardStatus {
  if (status === 'spent') return 'spent'
  if (balance <= 0) return 'spent'
  if (expiresAt) {
    const end = new Date(`${expiresAt}T23:59:59`)
    if (!Number.isNaN(end.getTime()) && end.getTime() < Date.now()) return 'expired'
  }
  if (status === 'expired') return 'expired'
  return 'active'
}

function mapDeal(row: Record<string, SqlValue>): Deal {
  return {
    id: Number(row.id),
    name: String(row.name),
    counterparty: String(row.counterparty ?? ''),
    capitalAllocated: Number(row.capital_allocated),
    expectedReturn: row.expected_return === null ? null : Number(row.expected_return),
    actualReturn: row.actual_return === null ? null : Number(row.actual_return),
    fundedAccountId:
      row.funded_account_id === null || row.funded_account_id === undefined
        ? null
        : Number(row.funded_account_id),
    status: row.status === 'closed' ? 'closed' : 'open',
    notes: String(row.notes ?? ''),
    openedAt: String(row.opened_at),
    closedAt: row.closed_at === null ? null : String(row.closed_at)
  }
}

function normalizeStatus(value: string): OrderStatus {
  if (value === 'ordered' || value === 'processing') return 'processing'
  if (value === 'in_transit' || value === 'shipped') return 'shipped'
  if (value === 'arrived' || value === 'delivered') return 'delivered'
  if (value === 'received') return 'received'
  return 'cancelled'
}

function orderWithItems(id: number): Order | undefined {
  const row = get<Record<string, SqlValue>>('SELECT * FROM shipments WHERE id = ?', [id])
  if (!row) return undefined
  const items = all<Record<string, SqlValue>>(
    'SELECT * FROM shipment_items WHERE shipment_id = ? ORDER BY id',
    [id]
  )
  const mappedItems = items.map((item) => ({
    id: Number(item.id),
    orderId: Number(item.shipment_id),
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
    vendorOrderNumber: String(row.vendor_order_number ?? ''),
    status: normalizeStatus(String(row.status)),
    orderedAt: row.ordered_at === null || row.ordered_at === undefined ? null : String(row.ordered_at),
    eta: row.eta === null ? null : String(row.eta),
    freightCost: Number(row.freight_cost),
    fundedDealId: row.funded_deal_id === null ? null : Number(row.funded_deal_id),
    fundedAccountId:
      row.funded_account_id === null || row.funded_account_id === undefined
        ? null
        : Number(row.funded_account_id),
    trackingNumber: String(row.tracking_number ?? ''),
    carrier: String(row.carrier ?? ''),
    confirmationUrl: String(row.confirmation_url ?? ''),
    lastLocation: String(row.last_location ?? ''),
    lastLat: row.last_lat === null || row.last_lat === undefined ? null : Number(row.last_lat),
    lastLng: row.last_lng === null || row.last_lng === undefined ? null : Number(row.last_lng),
    lastCheckedAt:
      row.last_checked_at === null || row.last_checked_at === undefined ? null : String(row.last_checked_at),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    receivedAt: row.received_at === null ? null : String(row.received_at),
    items: mappedItems,
    merchandiseValue
  }
}

function changeAccount(id: number, delta: number, kind: string, note: string, workingDelta = 0): void {
  const account = get<Record<string, SqlValue>>('SELECT * FROM capital_accounts WHERE id = ?', [id])
  if (!account) throw new Error('Capital source not found')
  const next = Number(account.available) + delta
  if (next < 0) throw new Error(`Not enough available in ${account.name}`)
  run('UPDATE capital_accounts SET available = ?, updated_at = ? WHERE id = ?', [next, nowIso(), id])
  capitalEvent(kind, delta, workingDelta, note, id)
}

function defaultCashAccountId(): number | null {
  const cash = get<{ id: number }>(
    "SELECT id FROM capital_accounts WHERE kind = 'cash' ORDER BY available DESC LIMIT 1"
  )
  if (cash) return Number(cash.id)
  const any = get<{ id: number }>('SELECT id FROM capital_accounts ORDER BY available DESC LIMIT 1')
  return any ? Number(any.id) : null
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
      funded_account_id INTEGER,
      status TEXT NOT NULL DEFAULT 'open',
      notes TEXT NOT NULL DEFAULT '',
      opened_at TEXT NOT NULL,
      closed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT NOT NULL,
      supplier TEXT NOT NULL DEFAULT '',
      vendor_order_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'processing',
      ordered_at TEXT,
      eta TEXT,
      freight_cost REAL NOT NULL DEFAULT 0,
      funded_deal_id INTEGER,
      funded_account_id INTEGER,
      tracking_number TEXT NOT NULL DEFAULT '',
      carrier TEXT NOT NULL DEFAULT '',
      confirmation_url TEXT NOT NULL DEFAULT '',
      last_location TEXT NOT NULL DEFAULT '',
      last_lat REAL,
      last_lng REAL,
      last_checked_at TEXT,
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
    CREATE TABLE IF NOT EXISTS capital_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      available REAL NOT NULL DEFAULT 0,
      credit_limit REAL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS capital_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      account_id INTEGER,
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
    CREATE TABLE IF NOT EXISTS gift_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      retailer TEXT NOT NULL DEFAULT '',
      code TEXT NOT NULL DEFAULT '',
      pin TEXT NOT NULL DEFAULT '',
      balance REAL NOT NULL DEFAULT 0,
      face_value REAL,
      discount_percent REAL NOT NULL DEFAULT 0,
      order_group_id INTEGER,
      purchased_at TEXT,
      expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES capital_accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS gift_card_order_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inventory_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      source_order_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );
  `)
}

function migrate(): void {
  ensureColumn('deals', 'funded_account_id', 'INTEGER')
  ensureColumn('shipments', 'vendor_order_number', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('shipments', 'ordered_at', 'TEXT')
  ensureColumn('shipments', 'funded_account_id', 'INTEGER')
  ensureColumn('shipments', 'tracking_number', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('shipments', 'carrier', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('shipments', 'confirmation_url', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('shipments', 'last_location', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('shipments', 'last_lat', 'REAL')
  ensureColumn('shipments', 'last_lng', 'REAL')
  ensureColumn('shipments', 'last_checked_at', 'TEXT')
  ensureColumn('capital_events', 'account_id', 'INTEGER')

  db.exec(`
    CREATE TABLE IF NOT EXISTS gift_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      retailer TEXT NOT NULL DEFAULT '',
      code TEXT NOT NULL DEFAULT '',
      pin TEXT NOT NULL DEFAULT '',
      balance REAL NOT NULL DEFAULT 0,
      face_value REAL,
      discount_percent REAL NOT NULL DEFAULT 0,
      order_group_id INTEGER,
      purchased_at TEXT,
      expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES capital_accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS gift_card_order_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inventory_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      source_order_id INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );
  `)
  ensureColumn('gift_cards', 'discount_percent', 'REAL NOT NULL DEFAULT 0')
  ensureColumn('gift_cards', 'order_group_id', 'INTEGER')

  // Migrate pooled product qty into individual on-hand units (once).
  const productsNeedingUnits = all<{ id: number; quantity: number; unit_cost: number; sku: string }>(
    `SELECT p.id, p.quantity, p.unit_cost, p.sku FROM products p
     WHERE p.quantity > 0
       AND NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.product_id = p.id)`
  )
  for (const product of productsNeedingUnits) {
    const qty = Math.max(0, Math.floor(Number(product.quantity)))
    const stamped = nowIso()
    for (let i = 0; i < qty; i += 1) {
      run(
        `INSERT INTO inventory_units (product_id, unit_cost, notes, source_order_id, created_at)
         VALUES (?, ?, ?, NULL, ?)`,
        [product.id, Number(product.unit_cost), 'Migrated from pooled SKU quantity', stamped]
      )
    }
    syncProductFromUnits(product.id)
  }

  run("UPDATE shipments SET status = 'processing' WHERE status = 'ordered'")
  run("UPDATE shipments SET status = 'shipped' WHERE status = 'in_transit'")
  run("UPDATE shipments SET status = 'delivered' WHERE status = 'arrived'")

  const accountCount = get<{ n: number }>('SELECT COUNT(*) as n FROM capital_accounts')?.n ?? 0
  if (Number(accountCount) === 0) {
    const leftover =
      get<{ n: number }>('SELECT COALESCE(SUM(available_delta), 0) as n FROM capital_events')?.n ?? 0
    const stamped = nowIso()
    run(
      `INSERT INTO capital_accounts (name, kind, available, credit_limit, notes, created_at, updated_at)
       VALUES (?, 'cash', ?, NULL, ?, ?, ?)`,
      [
        'Operating cash',
        Math.max(0, Number(leftover)),
        'Migrated from the previous single cash pool.',
        stamped,
        stamped
      ]
    )
    const cashId = lastId()
    run('UPDATE deals SET funded_account_id = ? WHERE funded_account_id IS NULL', [cashId])
    run('UPDATE shipments SET funded_account_id = ? WHERE funded_account_id IS NULL AND funded_deal_id IS NULL', [
      cashId
    ])
  }

  // Preserve pooled gift-card balances as individual cards when upgrading.
  const giftAccounts = all<{ id: number; available: number; name: string }>(
    "SELECT id, available, name FROM capital_accounts WHERE kind = 'gift_card'"
  )
  for (const account of giftAccounts) {
    const cardCount =
      get<{ n: number }>('SELECT COUNT(*) as n FROM gift_cards WHERE account_id = ?', [account.id])?.n ?? 0
    if (Number(cardCount) === 0 && Number(account.available) > 0) {
      const stamped = nowIso()
      run(
        `INSERT INTO gift_cards
          (account_id, retailer, code, pin, balance, face_value, purchased_at, expires_at, status, notes, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?, NULL, NULL, 'active', ?, ?, ?)`,
        [
          account.id,
          account.name || 'Gift cards',
          Number(account.available),
          Number(account.available),
          'Migrated from pooled gift-card balance.',
          stamped,
          stamped
        ]
      )
    }
  }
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

  run(
    `INSERT INTO capital_accounts (name, kind, available, credit_limit, notes, created_at, updated_at)
     VALUES (?, 'cash', ?, NULL, ?, ?, ?)`,
    ['Operating cash', 250000, 'Checking / operating cash.', stamped, stamped]
  )
  const cashId = lastId()
  capitalEvent('opening', 250000, 0, 'Opened operating cash', cashId)

  run(
    `INSERT INTO capital_accounts (name, kind, available, credit_limit, notes, created_at, updated_at)
     VALUES (?, 'gift_card', ?, NULL, ?, ?, ?)`,
    ['Vendor gift cards', 0, 'Click in to manage individual gift cards.', stamped, stamped]
  )
  const cardsId = lastId()
  const seedCards: { retailer: string; code: string; balance: number; expires: string }[] = [
    { retailer: 'Amazon', code: 'AMZN-SEED-1001', balance: 5000, expires: daysFromNow(365) },
    { retailer: 'Costco', code: 'COSTCO-SEED-220', balance: 4000, expires: daysFromNow(180) },
    { retailer: "Sam's Club", code: 'SAMS-SEED-88', balance: 3400, expires: daysFromNow(90) }
  ]
  let giftTotal = 0
  for (const card of seedCards) {
    giftTotal += card.balance
    run(
      `INSERT INTO gift_cards
        (account_id, retailer, code, pin, balance, face_value, purchased_at, expires_at, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, '', ?, ?, ?, ?, 'active', '', ?, ?)`,
      [
        cardsId,
        card.retailer,
        card.code,
        card.balance,
        card.balance,
        stamped.slice(0, 10),
        card.expires,
        stamped,
        stamped
      ]
    )
  }
  run('UPDATE capital_accounts SET available = ?, updated_at = ? WHERE id = ?', [giftTotal, stamped, cardsId])
  capitalEvent('opening', giftTotal, 0, 'Opened vendor gift cards', cardsId)

  run(
    `INSERT INTO capital_accounts (name, kind, available, credit_limit, notes, created_at, updated_at)
     VALUES (?, 'line_of_credit', ?, ?, ?, ?, ?)`,
    ['Chase business LOC', 80000, 150000, 'Remaining available credit on the operating line.', stamped, stamped]
  )
  const locId = lastId()
  capitalEvent('opening', 80000, 0, 'Opened Chase business line of credit', locId)
  log('capital', 'Capital sources loaded: cash, gift cards, and line of credit')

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
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, '', ?, ?)`,
      [
        product[0],
        product[1],
        product[2],
        product[3],
        product[4],
        product[6],
        product[7],
        stamped,
        stamped
      ]
    )
    const productId = lastId()
    insertInventoryUnits(productId, product[5], product[3], 'Seed stock', null)
  }

  run(
    `INSERT INTO deals (name, counterparty, capital_allocated, expected_return, actual_return, funded_account_id, status, notes, opened_at, closed_at)
     VALUES (?, ?, ?, ?, NULL, ?, 'open', ?, ?, NULL)`,
    [
      'Northeast beverage fill-in',
      'Hudson Valley Beverages',
      52000,
      63800,
      cashId,
      'Working capital parked against PO HV-8841. Expected turn 18 days.',
      stamped
    ]
  )
  const dealA = lastId()
  changeAccount(cashId, -52000, 'deal_open', 'Allocated to Northeast beverage fill-in', 52000)
  log('deal', 'Opened deal: Northeast beverage fill-in ($52,000 working capital)')

  run(
    `INSERT INTO deals (name, counterparty, capital_allocated, expected_return, actual_return, funded_account_id, status, notes, opened_at, closed_at)
     VALUES (?, ?, ?, ?, NULL, ?, 'open', ?, ?, NULL)`,
    [
      'Club-store snack drop',
      'Peakline Snacks Co.',
      33500,
      41200,
      cashId,
      'Seasonal club pack. Inventory lands next week.',
      stamped
    ]
  )
  changeAccount(cashId, -33500, 'deal_open', 'Allocated to Club-store snack drop', 33500)
  log('deal', 'Opened deal: Club-store snack drop ($33,500 working capital)')

  run(
    `INSERT INTO shipments (reference, supplier, vendor_order_number, status, ordered_at, eta, freight_cost, funded_deal_id, funded_account_id, tracking_number, carrier, confirmation_url, last_location, last_lat, last_lng, notes, created_at, received_at)
     VALUES (?, ?, ?, 'shipped', ?, ?, 1840, ?, NULL, ?, 'ups', ?, ?, ?, ?, ?, ?, NULL)`,
    [
      'INB-1042',
      'Hudson Valley Beverages',
      'HV-8841',
      daysFromNow(-4),
      daysFromNow(3),
      dealA,
      '1ZBBDIST0123456784',
      'https://example.com/orders/HV-8841/confirmation',
      'Harrisburg, PA',
      40.2732,
      -76.8867,
      'Beverage fill-in on the road.',
      stamped
    ]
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
  log('order', 'Order INB-1042 shipped from Hudson Valley Beverages')

  run(
    `INSERT INTO shipments (reference, supplier, vendor_order_number, status, ordered_at, eta, freight_cost, funded_deal_id, funded_account_id, tracking_number, carrier, confirmation_url, last_location, last_lat, last_lng, notes, created_at, received_at)
     VALUES (?, ?, ?, 'processing', ?, ?, 960, NULL, ?, '', '', ?, '', NULL, NULL, ?, ?, NULL)`,
    [
      'INB-1048',
      'Northline Frozen Foods',
      'NF-22019',
      daysFromNow(-1),
      daysFromNow(9),
      cashId,
      'https://example.com/orders/NF-22019/confirmation',
      'Paid from operating cash on receipt.',
      stamped
    ]
  )
  const shipB = lastId()
  run(
    `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost) VALUES (?, 7, 'FRZ-1519', 'Frozen Dumpling Case', 80, 21.75)`,
    [shipB]
  )
  log('order', 'Order INB-1048 processing at Northline Frozen Foods')

  run(
    `INSERT INTO shipments (reference, supplier, vendor_order_number, status, ordered_at, eta, freight_cost, funded_deal_id, funded_account_id, tracking_number, carrier, confirmation_url, last_location, last_lat, last_lng, notes, created_at, received_at)
     VALUES (?, ?, ?, 'delivered', ?, ?, 640, NULL, ?, ?, 'usps', ?, ?, ?, ?, ?, ?, NULL)`,
    [
      'INB-1039',
      'Cedar Household Supply',
      'CHS-7731',
      daysFromNow(-8),
      daysFromNow(0),
      locId,
      '9400111899562537865493',
      'https://example.com/orders/CHS-7731/confirmation',
      'Newark, NJ',
      40.7357,
      -74.1724,
      'At the door. Ready to receive into inventory.',
      stamped
    ]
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
  log('order', 'Order INB-1039 delivered from Cedar Household Supply')
}

export async function initDatabase(): Promise<void> {
  if (!userDataDir) throw new Error('configureDatabase() must be called before initDatabase()')
  fs.mkdirSync(userDataDir, { recursive: true })
  const SQL = await initSqlJs({
    locateFile: () => wasmFile()
  })
  dbPath = path.join(userDataDir, 'bb-terminal.sqlite')
  if (fs.existsSync(dbPath)) {
    const file = fs.readFileSync(dbPath)
    db = new SQL.Database(file)
    createSchema()
    migrate()
    persist()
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
    currency: map.currency || 'USD',
    trackingApiKey: map.trackingApiKey || '',
    darkMode: map.darkMode === '1' || map.darkMode === 'true'
  }
}

export function saveSettings(settings: Settings): void {
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['companyName', settings.companyName])
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['currency', settings.currency])
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'trackingApiKey',
    settings.trackingApiKey.trim()
  ])
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    'darkMode',
    settings.darkMode ? '1' : '0'
  ])
  persist()
}

export function getDashboard(): DashboardData {
  const available =
    get<{ n: number }>('SELECT COALESCE(SUM(available), 0) as n FROM capital_accounts')?.n ?? 0

  const inventory = get<{ units: number; value: number; skus: number; low: number }>(
    `SELECT
      (SELECT COALESCE(COUNT(*), 0) FROM inventory_units) as units,
      (SELECT COALESCE(SUM(unit_cost), 0) FROM inventory_units) as value,
      (SELECT COUNT(*) FROM products) as skus,
      (SELECT COUNT(*) FROM products WHERE quantity > 0 AND quantity <= reorder_point) as low`
  ) || { units: 0, value: 0, skus: 0, low: 0 }

  const resell = get<{ resell: number; valued_cost: number; unpriced: number }>(
    `SELECT
      COALESCE(SUM(CASE WHEN p.unit_price > 0 THEN p.unit_price ELSE 0 END), 0) as resell,
      COALESCE(SUM(CASE WHEN p.unit_price > 0 THEN u.unit_cost ELSE 0 END), 0) as valued_cost,
      COALESCE(SUM(CASE WHEN p.unit_price > 0 THEN 0 ELSE 1 END), 0) as unpriced
     FROM inventory_units u
     JOIN products p ON p.id = u.product_id`
  ) || { resell: 0, valued_cost: 0, unpriced: 0 }

  const inbound = get<{ count: number; units: number; value: number }>(
    `SELECT
      COUNT(DISTINCT s.id) as count,
      COALESCE(SUM(i.quantity), 0) as units,
      COALESCE(SUM(i.quantity * i.unit_cost), 0) + COALESCE((
        SELECT SUM(freight_cost) FROM shipments WHERE status IN ('processing','shipped','delivered')
      ), 0) as value
     FROM shipments s
     LEFT JOIN shipment_items i ON i.shipment_id = s.id
     WHERE s.status IN ('processing','shipped','delivered')`
  ) || { count: 0, units: 0, value: 0 }

  const openDeals = get<{ n: number }>('SELECT COUNT(*) as n FROM deals WHERE status = ?', ['open'])?.n ?? 0

  const capitalByAccount = all<{ id: number; name: string; kind: string; available: number }>(
    'SELECT id, name, kind, available FROM capital_accounts ORDER BY available DESC'
  )

  const shipmentPins: ShipmentPin[] = all<Record<string, SqlValue>>(
    `SELECT id, reference, supplier, status, tracking_number, carrier, confirmation_url, last_location, last_lat, last_lng, last_checked_at
     FROM shipments
     WHERE status IN ('processing','shipped','delivered')
     ORDER BY id DESC`
  ).map((row) => ({
    id: Number(row.id),
    reference: String(row.reference),
    supplier: String(row.supplier ?? ''),
    status: normalizeStatus(String(row.status)),
    trackingNumber: String(row.tracking_number ?? ''),
    carrier: String(row.carrier ?? ''),
    confirmationUrl: String(row.confirmation_url ?? ''),
    locationLabel: String(row.last_location ?? ''),
    lat: row.last_lat === null || row.last_lat === undefined ? null : Number(row.last_lat),
    lng: row.last_lng === null || row.last_lng === undefined ? null : Number(row.last_lng),
    lastCheckedAt:
      row.last_checked_at === null || row.last_checked_at === undefined ? null : String(row.last_checked_at)
  }))

  const recentActivity = all<ActivityItem>(
    'SELECT id, kind, message, created_at as createdAt FROM activity ORDER BY id DESC LIMIT 8'
  )

  return {
    availableCapital: Number(available),
    workingCapital: Number(inventory.value) + Number(inbound.value),
    totalCapital: Number(available) + Number(inventory.value) + Number(inbound.value),
    inventoryUnits: Number(inventory.units),
    inventoryValue: Number(inventory.value),
    inventoryResellValue: Number(resell.resell),
    inventoryExpectedProfit: Number(resell.resell) - Number(resell.valued_cost),
    inventoryUnpricedUnits: Number(resell.unpriced),
    inventorySkus: Number(inventory.skus),
    inboundCount: Number(inbound.count),
    inboundUnits: Number(inbound.units),
    inboundValue: Number(inbound.value),
    openDeals: Number(openDeals),
    lowStockCount: Number(inventory.low),
    recentActivity,
    capitalByAccount,
    shipmentPins
  }
}

export function listProducts(): Product[] {
  return all<Record<string, SqlValue>>(
    `SELECT p.*,
      (SELECT COALESCE(SUM(u.unit_cost), 0) FROM inventory_units u WHERE u.product_id = p.id) as total_cost,
      (SELECT COUNT(*) FROM inventory_units u WHERE u.product_id = p.id) as quantity
     FROM products p
     ORDER BY p.name`
  ).map(mapProduct)
}

export function upsertProduct(input: ProductInput, id?: number): void {
  if (!input.sku.trim()) throw new Error('SKU is required')
  if (!input.name.trim()) throw new Error('Name is required')
  if (!Number.isFinite(input.unitPrice) || input.unitPrice < 0) {
    throw new Error('Estimated resell must be zero or more')
  }
  const stamped = nowIso()
  if (id) {
    const current = get<Record<string, SqlValue>>('SELECT * FROM products WHERE id = ?', [id])
    if (!current) throw new Error('Product not found')
    run(
      `UPDATE products SET sku=?, name=?, category=?, unit_price=?, location=?, reorder_point=?, notes=?, updated_at=? WHERE id=?`,
      [
        input.sku.trim(),
        input.name.trim(),
        input.category.trim(),
        input.unitPrice,
        input.location.trim(),
        input.reorderPoint,
        input.notes.trim(),
        stamped,
        id
      ]
    )
    syncProductFromUnits(id)
    log('inventory', `Updated SKU shell ${input.sku}`)
  } else {
    const clash = get<{ id: number }>('SELECT id FROM products WHERE sku = ?', [input.sku.trim()])
    if (clash) throw new Error('That SKU already exists')
    run(
      `INSERT INTO products (sku, name, category, unit_cost, unit_price, quantity, location, reorder_point, notes, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?)`,
      [
        input.sku.trim(),
        input.name.trim(),
        input.category.trim(),
        input.unitPrice,
        input.location.trim(),
        input.reorderPoint,
        input.notes.trim(),
        stamped,
        stamped
      ]
    )
    log('inventory', `Added SKU shell ${input.sku} - ${input.name}`)
  }
  persist()
}

export function deleteProduct(id: number): void {
  const product = get<{ sku: string }>('SELECT sku FROM products WHERE id = ?', [id])
  run('DELETE FROM inventory_units WHERE product_id = ?', [id])
  run('DELETE FROM products WHERE id = ?', [id])
  if (product) log('inventory', `Removed product ${product.sku}`)
  persist()
}

export function listInventoryUnits(productId: number): InventoryUnit[] {
  const product = get<{ id: number }>('SELECT id FROM products WHERE id = ?', [productId])
  if (!product) throw new Error('Product not found')
  return all<Record<string, SqlValue>>(
    'SELECT * FROM inventory_units WHERE product_id = ? ORDER BY unit_cost ASC, id ASC',
    [productId]
  ).map(mapInventoryUnit)
}

export function addInventoryUnits(input: InventoryUnitInput): void {
  const product = get<{ sku: string }>('SELECT sku FROM products WHERE id = ?', [input.productId])
  if (!product) throw new Error('Product not found')
  insertInventoryUnits(input.productId, input.quantity, input.unitCost, input.notes, null)
  log(
    'inventory',
    `Added ${input.quantity} unit(s) to ${product.sku} @ $${Number(input.unitCost).toFixed(2)}`
  )
  persist()
}

export function updateInventoryUnit(id: number, unitCost: number, notes: string): void {
  const unit = get<Record<string, SqlValue>>('SELECT * FROM inventory_units WHERE id = ?', [id])
  if (!unit) throw new Error('Inventory unit not found')
  if (!Number.isFinite(unitCost) || unitCost < 0) throw new Error('Unit cost must be zero or more')
  run('UPDATE inventory_units SET unit_cost = ?, notes = ? WHERE id = ?', [
    unitCost,
    notes.trim(),
    id
  ])
  syncProductFromUnits(Number(unit.product_id))
  log('inventory', `Updated inventory unit #${id} cost`)
  persist()
}

export function deleteInventoryUnit(id: number): void {
  const unit = get<Record<string, SqlValue>>('SELECT * FROM inventory_units WHERE id = ?', [id])
  if (!unit) throw new Error('Inventory unit not found')
  const productId = Number(unit.product_id)
  run('DELETE FROM inventory_units WHERE id = ?', [id])
  syncProductFromUnits(productId)
  log('inventory', `Removed inventory unit #${id}`)
  persist()
}

export function adjustStock(id: number, delta: number, note: string): void {
  const product = get<Record<string, SqlValue>>('SELECT * FROM products WHERE id = ?', [id])
  if (!product) throw new Error('Product not found')
  if (!Number.isInteger(delta) || delta === 0) throw new Error('Enter a whole-number adjustment')
  if (delta > 0) {
    const cost = Number(product.unit_cost) || 0
    insertInventoryUnits(id, delta, cost, note.trim() || 'Stock adjustment (+)', null)
  } else {
    const remove = Math.abs(delta)
    const units = all<{ id: number }>(
      'SELECT id FROM inventory_units WHERE product_id = ? ORDER BY id ASC LIMIT ?',
      [id, remove]
    )
    if (units.length < remove) throw new Error('Quantity cannot go below zero')
    for (const unit of units) {
      run('DELETE FROM inventory_units WHERE id = ?', [unit.id])
    }
    syncProductFromUnits(id)
  }
  log('inventory', `Adjusted ${product.sku} by ${delta > 0 ? '+' : ''}${delta}. ${note}`.trim())
  persist()
}

export function recordSale(id: number, quantity: number, unitPrice: number): void {
  const product = get<Record<string, SqlValue>>('SELECT * FROM products WHERE id = ?', [id])
  if (!product) throw new Error('Product not found')
  if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('Quantity must be a positive whole number')
  const units = all<{ id: number }>(
    'SELECT id FROM inventory_units WHERE product_id = ? ORDER BY id ASC LIMIT ?',
    [id, quantity]
  )
  if (units.length < quantity) throw new Error('Not enough on-hand inventory')
  for (const unit of units) {
    run('DELETE FROM inventory_units WHERE id = ?', [unit.id])
  }
  syncProductFromUnits(id)
  const proceeds = quantity * unitPrice
  const accountId = defaultCashAccountId()
  if (accountId) {
    changeAccount(accountId, proceeds, 'sale', `Sale of ${quantity} x ${product.sku}`)
  } else {
    capitalEvent('sale', proceeds, 0, `Sale of ${quantity} x ${product.sku}`)
  }
  log('sale', `Sold ${quantity} x ${product.sku} for $${proceeds.toFixed(2)}`)
  persist()
}

export function listAccounts(): CapitalAccount[] {
  return all<Record<string, SqlValue>>('SELECT * FROM capital_accounts ORDER BY name').map(mapAccount)
}

export function upsertAccount(input: CapitalAccountInput, id?: number): void {
  if (!input.name.trim()) throw new Error('Name is required')
  const stamped = nowIso()
  if (id) {
    const current = get<Record<string, SqlValue>>('SELECT * FROM capital_accounts WHERE id = ?', [id])
    if (!current) throw new Error('Capital source not found')
    const cards = giftCardCount(id)
    const isGift = input.kind === 'gift_card'
    const available = isGift && cards > 0 ? Number(current.available) : input.available
    const delta = available - Number(current.available)
    run(
      `UPDATE capital_accounts SET name=?, kind=?, available=?, credit_limit=?, notes=?, updated_at=? WHERE id=?`,
      [
        input.name.trim(),
        input.kind,
        available,
        input.creditLimit,
        input.notes.trim(),
        stamped,
        id
      ]
    )
    if (delta !== 0) {
      capitalEvent('adjustment', delta, 0, `Adjusted ${input.name.trim()} balance`, id)
    }
    if (isGift && cards === 0 && input.available > 0 && Number(current.available) === 0) {
      run(
        `INSERT INTO gift_cards
          (account_id, retailer, code, pin, balance, face_value, purchased_at, expires_at, status, notes, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?, NULL, NULL, 'active', ?, ?, ?)`,
        [
          id,
          input.name.trim(),
          input.available,
          input.available,
          'Opening balance for this gift card source.',
          stamped,
          stamped
        ]
      )
      syncGiftCardAccountBalance(id)
    } else if (isGift && cards > 0) {
      syncGiftCardAccountBalance(id)
    }
    log('capital', `Updated capital source ${input.name.trim()}`)
  } else {
    run(
      `INSERT INTO capital_accounts (name, kind, available, credit_limit, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.name.trim(),
        input.kind,
        input.kind === 'gift_card' ? 0 : input.available,
        input.creditLimit,
        input.notes.trim(),
        stamped,
        stamped
      ]
    )
    const newId = lastId()
    if (input.kind === 'gift_card' && input.available > 0) {
      run(
        `INSERT INTO gift_cards
          (account_id, retailer, code, pin, balance, face_value, purchased_at, expires_at, status, notes, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?, NULL, NULL, 'active', ?, ?, ?)`,
        [
          newId,
          input.name.trim(),
          input.available,
          input.available,
          'Opening balance for this gift card source.',
          stamped,
          stamped
        ]
      )
      run('UPDATE capital_accounts SET available = ?, updated_at = ? WHERE id = ?', [
        input.available,
        stamped,
        newId
      ])
      capitalEvent('opening', input.available, 0, `Opened ${input.name.trim()}`, newId)
    } else if (input.available !== 0) {
      capitalEvent('opening', input.available, 0, `Opened ${input.name.trim()}`, newId)
    }
    log('capital', `Added capital source ${input.name.trim()}`)
  }
  persist()
}

export function deleteAccount(id: number): void {
  const account = get<Record<string, SqlValue>>('SELECT * FROM capital_accounts WHERE id = ?', [id])
  if (!account) throw new Error('Capital source not found')
  const openDeals =
    get<{ n: number }>('SELECT COUNT(*) as n FROM deals WHERE status = ? AND funded_account_id = ?', [
      'open',
      id
    ])?.n ?? 0
  if (Number(openDeals) > 0) throw new Error('This source still funds an open deal')
  const remaining = Number(account.available)
  if (remaining !== 0) {
    capitalEvent('write_off', -remaining, 0, `Removed source ${account.name}`, id)
  }
  run('DELETE FROM gift_cards WHERE account_id = ?', [id])
  run('DELETE FROM capital_accounts WHERE id = ?', [id])
  log('capital', `Removed capital source ${account.name}`)
  persist()
}

export function adjustAccount(id: number, delta: number, note: string): void {
  if (delta === 0) throw new Error('Enter an amount')
  const account = get<Record<string, SqlValue>>('SELECT * FROM capital_accounts WHERE id = ?', [id])
  if (!account) throw new Error('Capital source not found')
  if (String(account.kind) === 'gift_card' && giftCardCount(id) > 0) {
    throw new Error('Adjust individual gift cards on the gift cards desk')
  }
  changeAccount(id, delta, delta > 0 ? 'deposit' : 'withdrawal', note.trim() || (delta > 0 ? 'Deposit' : 'Withdrawal'))
  log('capital', `${delta > 0 ? 'Deposited' : 'Withdrew'} $${Math.abs(delta).toLocaleString()}`)
  persist()
}

export function listGiftCards(accountId?: number): GiftCard[] {
  if (accountId != null) {
    requireGiftCardAccount(accountId)
    return all<Record<string, SqlValue>>(
      'SELECT * FROM gift_cards WHERE account_id = ? ORDER BY retailer COLLATE NOCASE, balance DESC',
      [accountId]
    ).map(mapGiftCard)
  }
  return all<Record<string, SqlValue>>(
    'SELECT * FROM gift_cards ORDER BY retailer COLLATE NOCASE, balance DESC'
  ).map(mapGiftCard)
}

export function upsertGiftCard(input: GiftCardInput, id?: number): void {
  const accountId = input.accountId > 0 ? requireGiftCardAccount(input.accountId).id : ensureGiftCardAccount()
  input = { ...input, accountId }
  if (!input.retailer.trim()) throw new Error('Retailer is required')
  if (!Number.isFinite(input.balance) || input.balance < 0) throw new Error('Balance must be zero or more')
  const discountPercent = Math.min(100, Math.max(0, Number(input.discountPercent) || 0))
  const stamped = nowIso()
  const status = normalizeGiftCardStatus(input.status, input.balance, input.expiresAt)
  const purchasedAt = input.purchasedAt?.trim() || null
  const expiresAt = input.expiresAt?.trim() || null
  const faceValue = input.faceValue

  if (id) {
    const current = get<Record<string, SqlValue>>('SELECT * FROM gift_cards WHERE id = ?', [id])
    if (!current) throw new Error('Gift card not found')
    if (Number(current.account_id) !== input.accountId) throw new Error('Gift card belongs to another source')
    run(
      `UPDATE gift_cards SET retailer=?, code=?, pin=?, balance=?, face_value=?, discount_percent=?,
        purchased_at=?, expires_at=?, status=?, notes=?, updated_at=? WHERE id=?`,
      [
        input.retailer.trim(),
        input.code.trim(),
        input.pin.trim(),
        input.balance,
        faceValue,
        discountPercent,
        purchasedAt,
        expiresAt,
        status,
        input.notes.trim(),
        stamped,
        id
      ]
    )
    log('capital', `Updated gift card ${input.retailer.trim()}`)
  } else {
    run(
      `INSERT INTO gift_cards
        (account_id, retailer, code, pin, balance, face_value, discount_percent, order_group_id,
         purchased_at, expires_at, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
      [
        input.accountId,
        input.retailer.trim(),
        input.code.trim(),
        input.pin.trim(),
        input.balance,
        faceValue,
        discountPercent,
        purchasedAt,
        expiresAt,
        status,
        input.notes.trim(),
        stamped,
        stamped
      ]
    )
    log('capital', `Added gift card ${input.retailer.trim()}`)
  }
  syncGiftCardAccountBalance(input.accountId)
  persist()
}

export function deleteGiftCard(id: number): void {
  const current = get<Record<string, SqlValue>>('SELECT * FROM gift_cards WHERE id = ?', [id])
  if (!current) throw new Error('Gift card not found')
  const accountId = Number(current.account_id)
  run('DELETE FROM gift_cards WHERE id = ?', [id])
  syncGiftCardAccountBalance(accountId)
  log('capital', `Removed gift card ${current.retailer}`)
  persist()
}

function mapOrderGroup(row: Record<string, SqlValue>, cards: GiftCard[]): GiftCardOrderGroup {
  return {
    id: Number(row.id),
    name: String(row.name),
    status: String(row.status ?? 'open') as GiftCardOrderGroupStatus,
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    cardCount: cards.length,
    faceTotal: giftCardGroupFaceTotal(cards),
    discountPercent: computeGiftCardGroupDiscount(cards),
    cards
  }
}

export function listGiftCardOrderGroups(status?: GiftCardOrderGroupStatus): GiftCardOrderGroup[] {
  const rows =
    status != null
      ? all<Record<string, SqlValue>>(
          'SELECT * FROM gift_card_order_groups WHERE status = ? ORDER BY updated_at DESC',
          [status]
        )
      : all<Record<string, SqlValue>>('SELECT * FROM gift_card_order_groups ORDER BY updated_at DESC')
  return rows.map((row) => {
    const cards = all<Record<string, SqlValue>>(
      'SELECT * FROM gift_cards WHERE order_group_id = ? ORDER BY retailer COLLATE NOCASE',
      [row.id]
    ).map(mapGiftCard)
    return mapOrderGroup(row, cards)
  })
}

export function createGiftCardOrderGroup(name: string, notes = ''): number {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Order group name is required')
  const stamped = nowIso()
  run(
    `INSERT INTO gift_card_order_groups (name, status, notes, created_at, updated_at)
     VALUES (?, 'open', ?, ?, ?)`,
    [trimmed, notes.trim(), stamped, stamped]
  )
  const id = lastId()
  log('capital', `Created gift card order group ${trimmed}`)
  persist()
  return id
}

export function deleteGiftCardOrderGroup(id: number): void {
  const group = get<Record<string, SqlValue>>('SELECT * FROM gift_card_order_groups WHERE id = ?', [id])
  if (!group) throw new Error('Order group not found')
  run('UPDATE gift_cards SET order_group_id = NULL, updated_at = ? WHERE order_group_id = ?', [
    nowIso(),
    id
  ])
  run('DELETE FROM gift_card_order_groups WHERE id = ?', [id])
  log('capital', `Removed gift card order group ${group.name}`)
  persist()
}

export function addGiftCardToOrderGroup(cardId: number, groupId: number): void {
  const card = get<Record<string, SqlValue>>('SELECT * FROM gift_cards WHERE id = ?', [cardId])
  if (!card) throw new Error('Gift card not found')
  const group = get<Record<string, SqlValue>>('SELECT * FROM gift_card_order_groups WHERE id = ?', [groupId])
  if (!group) throw new Error('Order group not found')
  if (String(group.status) !== 'open') throw new Error('That order group is closed')
  const stamped = nowIso()
  run('UPDATE gift_cards SET order_group_id = ?, updated_at = ? WHERE id = ?', [groupId, stamped, cardId])
  run('UPDATE gift_card_order_groups SET updated_at = ? WHERE id = ?', [stamped, groupId])
  log('capital', `Added ${card.retailer} to order group ${group.name}`)
  persist()
}

export function removeGiftCardFromOrderGroup(cardId: number): void {
  const card = get<Record<string, SqlValue>>('SELECT * FROM gift_cards WHERE id = ?', [cardId])
  if (!card) throw new Error('Gift card not found')
  const stamped = nowIso()
  const groupId = card.order_group_id
  run('UPDATE gift_cards SET order_group_id = NULL, updated_at = ? WHERE id = ?', [stamped, cardId])
  if (groupId != null) {
    run('UPDATE gift_card_order_groups SET updated_at = ? WHERE id = ?', [stamped, groupId])
  }
  log('capital', `Removed ${card.retailer} from order group`)
  persist()
}

export function createGiftCardOrderGroupAndAdd(cardId: number, name: string): number {
  const id = createGiftCardOrderGroup(name)
  addGiftCardToOrderGroup(cardId, id)
  return id
}

export function listOrders(): Order[] {
  const ids = all<{ id: number }>('SELECT id FROM shipments ORDER BY id DESC')
  return ids.map((row) => orderWithItems(row.id)!).filter(Boolean)
}

export function listTrackableOrders(): Order[] {
  return listOrders().filter(
    (order) =>
      order.status !== 'received' &&
      order.status !== 'cancelled' &&
      (order.trackingNumber.trim() !== '' || order.confirmationUrl.trim() !== '')
  )
}

export function createOrder(input: OrderInput): number {
  if (!input.reference.trim()) throw new Error('Reference is required')
  if (!input.items.length) throw new Error('Add at least one line item')
  const stamped = nowIso()
  const carrier = input.trackingNumber.trim() ? detectCarrier(input.trackingNumber) : ''
  run(
    `INSERT INTO shipments (reference, supplier, vendor_order_number, status, ordered_at, eta, freight_cost, funded_deal_id, funded_account_id, tracking_number, carrier, confirmation_url, last_location, last_lat, last_lng, notes, created_at, received_at)
     VALUES (?, ?, ?, 'processing', ?, ?, ?, ?, ?, ?, ?, ?, '', NULL, NULL, ?, ?, NULL)`,
    [
      input.reference.trim(),
      input.supplier.trim(),
      input.vendorOrderNumber.trim(),
      input.orderedAt || stamped.slice(0, 10),
      input.eta || null,
      input.freightCost || 0,
      input.fundedDealId,
      input.fundedAccountId,
      input.trackingNumber.trim(),
      carrier,
      input.confirmationUrl.trim(),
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
  log('order', `Created order ${input.reference.trim()} from ${input.supplier.trim() || 'supplier'}`)
  persist()
  return id
}

export function updateOrder(id: number, input: OrderInput): number {
  const order = orderWithItems(id)
  if (!order) throw new Error('Order not found')
  const carrier = input.trackingNumber.trim() ? detectCarrier(input.trackingNumber) : ''
  run(
    `UPDATE shipments SET reference=?, supplier=?, vendor_order_number=?, ordered_at=?, eta=?, freight_cost=?, funded_deal_id=?, funded_account_id=?, tracking_number=?, carrier=?, confirmation_url=?, notes=? WHERE id=?`,
    [
      input.reference.trim(),
      input.supplier.trim(),
      input.vendorOrderNumber.trim(),
      input.orderedAt || null,
      input.eta || null,
      input.freightCost || 0,
      input.fundedDealId,
      input.fundedAccountId,
      input.trackingNumber.trim(),
      carrier,
      input.confirmationUrl.trim(),
      input.notes.trim(),
      id
    ]
  )
  run('DELETE FROM shipment_items WHERE shipment_id = ?', [id])
  for (const item of input.items) {
    run(
      `INSERT INTO shipment_items (shipment_id, product_id, sku, product_name, quantity, unit_cost)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, item.productId ?? null, item.sku.trim(), item.productName.trim(), item.quantity, item.unitCost]
    )
  }
  log('order', `Updated order ${input.reference.trim()}`)
  persist()
  return id
}

export function updateOrderStatus(id: number, status: OrderStatus): void {
  const order = orderWithItems(id)
  if (!order) throw new Error('Order not found')
  if (order.status === 'received') throw new Error('Received orders are closed')
  if (status === 'received') {
    receiveOrder(id)
    return
  }
  run('UPDATE shipments SET status = ? WHERE id = ?', [status, id])
  log('order', `Order ${order.reference} marked ${status}`)
  persist()
}

export function receiveOrder(id: number): void {
  const order = orderWithItems(id)
  if (!order) throw new Error('Order not found')
  if (order.status === 'received') throw new Error('Already received')
  if (order.status === 'cancelled') throw new Error('Cancelled orders cannot be received')

  const stamped = nowIso()
  for (const item of order.items) {
    let product = get<Record<string, SqlValue>>('SELECT * FROM products WHERE sku = ?', [item.sku])
    if (!product) {
      run(
        `INSERT INTO products (sku, name, category, unit_cost, unit_price, quantity, location, reorder_point, notes, created_at, updated_at)
         VALUES (?, ?, 'Uncategorized', 0, 0, 0, '', 0, 'Created from order receipt', ?, ?)`,
        [item.sku, item.productName, stamped, stamped]
      )
      product = get<Record<string, SqlValue>>('SELECT * FROM products WHERE id = ?', [lastId()])!
    }
    insertInventoryUnits(
      Number(product.id),
      item.quantity,
      item.unitCost,
      `Received from ${order.reference}`,
      order.id
    )
  }

  const landed = order.merchandiseValue + order.freightCost
  if (!order.fundedDealId && landed > 0) {
    const accountId = order.fundedAccountId || defaultCashAccountId()
    if (accountId) {
      changeAccount(accountId, -landed, 'purchase', `Received ${order.reference} - inventory purchase`)
    } else {
      capitalEvent('purchase', -landed, 0, `Received ${order.reference} - inventory purchase`)
    }
  } else if (order.fundedDealId) {
    log('capital', `Order ${order.reference} received against deal #${order.fundedDealId} (no cash draw)`)
  }

  run("UPDATE shipments SET status = 'received', received_at = ? WHERE id = ?", [stamped, id])
  log('order', `Received order ${order.reference} into inventory`)
  persist()
}

export function applyTrackingUpdate(id: number, update: TrackingUpdate): void {
  const order = orderWithItems(id)
  if (!order) return
  const nextStatus = update.status ?? order.status
  const location =
    update.locationLabel !== undefined && update.locationLabel !== ''
      ? update.locationLabel
      : order.lastLocation
  const lat = update.lat !== undefined && update.lat !== null ? update.lat : order.lastLat
  const lng = update.lng !== undefined && update.lng !== null ? update.lng : order.lastLng
  const carrier = update.carrier || order.carrier || detectCarrier(order.trackingNumber)
  run(
    `UPDATE shipments SET status=?, carrier=?, last_location=?, last_lat=?, last_lng=?, last_checked_at=? WHERE id=?`,
    [nextStatus, carrier, location, lat, lng, nowIso(), id]
  )
  if (nextStatus !== order.status) {
    log('order', `Order ${order.reference} auto-updated to ${nextStatus}${location ? ` (${location})` : ''}`)
  } else if (update.locationLabel && update.locationLabel !== order.lastLocation) {
    log('order', `Order ${order.reference} location updated — ${update.locationLabel}`)
  }
  persist()
}

export function listDeals(): Deal[] {
  return all<Record<string, SqlValue>>('SELECT * FROM deals ORDER BY id DESC').map(mapDeal)
}

export function openDeal(input: DealInput): void {
  if (!input.name.trim()) throw new Error('Deal name is required')
  if (input.capitalAllocated <= 0) throw new Error('Allocation must be greater than zero')
  const accountId = input.fundedAccountId || defaultCashAccountId()
  if (!accountId) throw new Error('Add a capital source first')
  const stamped = nowIso()
  run(
    `INSERT INTO deals (name, counterparty, capital_allocated, expected_return, actual_return, funded_account_id, status, notes, opened_at, closed_at)
     VALUES (?, ?, ?, ?, NULL, ?, 'open', ?, ?, NULL)`,
    [
      input.name.trim(),
      input.counterparty.trim(),
      input.capitalAllocated,
      input.expectedReturn,
      accountId,
      input.notes.trim(),
      stamped
    ]
  )
  changeAccount(
    accountId,
    -input.capitalAllocated,
    'deal_open',
    `Opened deal ${input.name.trim()}`,
    input.capitalAllocated
  )
  log('deal', `Opened deal: ${input.name.trim()} ($${input.capitalAllocated.toLocaleString()} working capital)`)
  persist()
}

export function closeDeal(id: number, actualReturn: number, returnAccountId?: number | null): void {
  const deal = get<Record<string, SqlValue>>('SELECT * FROM deals WHERE id = ?', [id])
  if (!deal) throw new Error('Deal not found')
  if (String(deal.status) === 'closed') throw new Error('Deal already closed')
  const allocated = Number(deal.capital_allocated)
  const accountId =
    returnAccountId ||
    (deal.funded_account_id === null ? defaultCashAccountId() : Number(deal.funded_account_id))
  if (!accountId) throw new Error('Add a capital source first')
  run("UPDATE deals SET status = 'closed', actual_return = ?, closed_at = ? WHERE id = ?", [
    actualReturn,
    nowIso(),
    id
  ])
  changeAccount(accountId, actualReturn, 'deal_close', `Closed deal ${deal.name}`, -allocated)
  const pnl = actualReturn - allocated
  log(
    'deal',
    `Closed deal: ${deal.name}. Return $${actualReturn.toLocaleString()} (${pnl >= 0 ? '+' : ''}${pnl.toLocaleString()} vs allocated)`
  )
  persist()
}

export function listCapitalEvents(): CapitalEvent[] {
  return all<Record<string, SqlValue>>(
    'SELECT id, kind, account_id as accountId, available_delta as availableDelta, working_delta as workingDelta, note, created_at as createdAt FROM capital_events ORDER BY id DESC'
  ).map((row) => ({
    id: Number(row.id),
    kind: String(row.kind),
    accountId: row.accountId === null || row.accountId === undefined ? null : Number(row.accountId),
    availableDelta: Number(row.availableDelta),
    workingDelta: Number(row.workingDelta),
    note: String(row.note),
    createdAt: String(row.createdAt)
  }))
}

export function getDbPath(): string {
  return dbPath
}
