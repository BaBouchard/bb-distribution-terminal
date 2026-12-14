import { useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, number, when } from '../lib/format'
import { carrierLabel, detectCarrier } from '@shared/carrier'
import type {
  CapitalAccount,
  Deal,
  GiftCardOrderGroup,
  Order,
  OrderItemInput,
  OrderStatus,
  Product,
  ScrapedOrderDraft
} from '@shared/types'

function badge(status: string): string {
  if (status === 'received' || status === 'delivered') return 'ok'
  if (status === 'cancelled') return 'danger'
  if (status === 'shipped') return 'warn'
  return 'info'
}

const emptyItem = (): OrderItemInput => ({
  sku: '',
  productName: '',
  quantity: 1,
  unitCost: 0,
  productId: null
})

function emptyForm(): {
  reference: string
  supplier: string
  vendorOrderNumber: string
  orderedAt: string
  eta: string
  freightCost: string
  fundedDealId: string
  fundedAccountId: string
  trackingNumber: string
  confirmationUrl: string
  notes: string
  items: OrderItemInput[]
} {
  return {
    reference: '',
    supplier: '',
    vendorOrderNumber: '',
    orderedAt: new Date().toISOString().slice(0, 10),
    eta: '',
    freightCost: '0',
    fundedDealId: '',
    fundedAccountId: '',
    trackingNumber: '',
    confirmationUrl: '',
    notes: '',
    items: [emptyItem()]
  }
}

function fromOrder(order: Order) {
  return {
    reference: order.reference,
    supplier: order.supplier,
    vendorOrderNumber: order.vendorOrderNumber,
    orderedAt: order.orderedAt?.slice(0, 10) || '',
    eta: order.eta?.slice(0, 10) || '',
    freightCost: String(order.freightCost),
    fundedDealId: order.fundedDealId ? String(order.fundedDealId) : '',
    fundedAccountId: order.fundedAccountId ? String(order.fundedAccountId) : '',
    trackingNumber: order.trackingNumber,
    confirmationUrl: order.confirmationUrl,
    notes: order.notes,
    items: order.items.map((item) => ({
      sku: item.sku,
      productName: item.productName,
      quantity: item.quantity,
      unitCost: item.unitCost,
      productId: item.productId
    }))
  }
}

function fromScraped(draft: ScrapedOrderDraft) {
  return {
    reference: draft.reference,
    supplier: draft.supplier,
    vendorOrderNumber: draft.vendorOrderNumber,
    orderedAt: draft.orderedAt || new Date().toISOString().slice(0, 10),
    eta: draft.eta,
    freightCost: String(draft.freightCost),
    fundedDealId: '',
    fundedAccountId: '',
    trackingNumber: draft.trackingNumber,
    confirmationUrl: draft.confirmationUrl,
    notes: draft.notes,
    items: draft.items.map((item) => ({
      sku: item.sku,
      productName: item.productName,
      quantity: item.quantity,
      unitCost: item.unitCost,
      productId: null as number | null
    }))
  }
}

export function Orders({
  orders,
  products,
  deals,
  accounts,
  orderGroups,
  currency,
  onRefresh
}: {
  orders: Order[]
  products: Product[]
  deals: Deal[]
  accounts: CapitalAccount[]
  orderGroups: GiftCardOrderGroup[]
  currency: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState(emptyForm())
  const [detail, setDetail] = useState<Order | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [importUrl, setImportUrl] = useState('')
  const [discountPercent, setDiscountPercent] = useState('0')
  const [importGroupId, setImportGroupId] = useState('')
  const [importing, setImporting] = useState(false)
  const [importPreview, setImportPreview] = useState<ScrapedOrderDraft | null>(null)

  const openOrderGroups = useMemo(
    () => orderGroups.filter((group) => group.status === 'open' && group.cardCount > 0),
    [orderGroups]
  )

  const selectedImportGroup = useMemo(
    () => openOrderGroups.find((group) => String(group.id) === importGroupId) || null,
    [openOrderGroups, importGroupId]
  )

  const discountLocked = Boolean(selectedImportGroup)

  const rows = useMemo(() => {
    return orders.filter((order) =>
      filter === 'all' ? true : order.status !== 'received' && order.status !== 'cancelled'
    )
  }, [orders, filter])

  function payload() {
    return {
      reference: form.reference,
      supplier: form.supplier,
      vendorOrderNumber: form.vendorOrderNumber,
      orderedAt: form.orderedAt,
      eta: form.eta,
      freightCost: Number(form.freightCost),
      fundedDealId: form.fundedDealId ? Number(form.fundedDealId) : null,
      fundedAccountId: form.fundedAccountId ? Number(form.fundedAccountId) : null,
      trackingNumber: form.trackingNumber,
      confirmationUrl: form.confirmationUrl,
      notes: form.notes,
      items: form.items.filter((item) => item.sku && item.productName)
    }
  }

  async function save(): Promise<void> {
    setError('')
    const result = editingId
      ? await window.api.updateOrder(editingId, payload())
      : await window.api.createOrder(payload())
    if (!result.ok) {
      setError(result.error || 'Could not save order')
      return
    }
    setEditingId(null)
    setForm(emptyForm())
    setShowForm(false)
    setImportPreview(null)
    await onRefresh()
  }

  async function setStatus(order: Order, status: OrderStatus): Promise<void> {
    setError('')
    const result =
      status === 'received'
        ? await window.api.receiveOrder(order.id)
        : await window.api.updateOrderStatus(order.id, status)
    if (!result.ok) setError(result.error || 'Could not update order')
    await onRefresh()
  }

  async function refreshTracking(id: number): Promise<void> {
    setError('')
    const result = await window.api.refreshOrder(id)
    if (!result.ok) setError(result.error || 'Could not refresh tracking')
    await onRefresh()
  }

  async function runImportScrape(): Promise<void> {
    setError('')
    setImporting(true)
    setImportPreview(null)
    const rate = selectedImportGroup
      ? selectedImportGroup.discountPercent
      : Number(discountPercent) || 0
    const result = await window.api.scrapeOrderConfirmation(importUrl.trim(), rate)
    setImporting(false)
    if (!result.ok || !result.data) {
      setError(result.error || 'Could not scrape confirmation page')
      return
    }
    setImportPreview(result.data)
  }

  function openScrapedInForm(): void {
    if (!importPreview) return
    setEditingId(null)
    setForm(fromScraped(importPreview))
    setShowImport(false)
    setShowForm(true)
  }

  function fillFromProduct(index: number, sku: string): void {
    const product = products.find((item) => item.sku === sku)
    setForm((current) => {
      const items = [...current.items]
      items[index] = {
        sku,
        productName: product?.name || items[index].productName,
        quantity: items[index].quantity,
        unitCost: product?.unitCost || items[index].unitCost,
        productId: product?.id ?? null
      }
      return { ...current, items }
    })
  }

  const openDeals = deals.filter((deal) => deal.status === 'open')
  const detectedCarrier = useMemo(() => {
    const id = detectCarrier(form.trackingNumber)
    return form.trackingNumber.trim() ? carrierLabel(id) : ''
  }, [form.trackingNumber])

  const discountRate = selectedImportGroup
    ? selectedImportGroup.discountPercent
    : Number(discountPercent) || 0

  return (
    <>
      <div className="toolbar">
        <button className={`btn ghost ${filter === 'open' ? 'primary' : ''}`} onClick={() => setFilter('open')}>
          Open orders
        </button>
        <button className={`btn ghost ${filter === 'all' ? 'primary' : ''}`} onClick={() => setFilter('all')}>
          All orders
        </button>
        <button className="btn ghost" onClick={() => void window.api.refreshAllOrders().then(onRefresh)}>
          Refresh all tracking
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            setError('')
            setImportUrl('')
            setDiscountPercent('0')
            setImportGroupId('')
            setImportPreview(null)
            setShowImport(true)
          }}
        >
          Import from confirmation
        </button>
        <button
          className="btn primary"
          onClick={() => {
            setEditingId(null)
            setForm(emptyForm())
            setShowForm(true)
          }}
        >
          Add order manually
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Reference</th>
              <th>Supplier</th>
              <th>Status</th>
              <th>Tracking</th>
              <th>Location</th>
              <th>ETA</th>
              <th>Value</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((order) => (
              <tr key={order.id}>
                <td className="num">{order.reference}</td>
                <td>{order.supplier}</td>
                <td>
                  <span className={`badge ${badge(order.status)}`}>{order.status}</span>
                </td>
                <td className="num">
                  {order.trackingNumber || '—'}
                  {order.carrier ? <div className="muted">{carrierLabel(order.carrier)}</div> : null}
                </td>
                <td>{order.lastLocation || '—'}</td>
                <td>{when(order.eta)}</td>
                <td className="num">{money(order.merchandiseValue + order.freightCost, currency)}</td>
                <td>
                  <button className="btn small ghost" onClick={() => setDetail(order)}>
                    Details
                  </button>{' '}
                  {order.confirmationUrl ? (
                    <button className="btn small ghost" onClick={() => void window.api.openOrderUrl(order.confirmationUrl)}>
                      Confirmation
                    </button>
                  ) : null}{' '}
                  {order.status !== 'received' && order.status !== 'cancelled' ? (
                    <button className="btn small ghost" onClick={() => void refreshTracking(order.id)}>
                      Track
                    </button>
                  ) : null}{' '}
                  {order.status === 'delivered' ? (
                    <button className="btn small primary" onClick={() => void setStatus(order, 'received')}>
                      Receive
                    </button>
                  ) : null}{' '}
                  {order.status !== 'received' && order.status !== 'cancelled' ? (
                    <button className="btn small danger" onClick={() => void setStatus(order, 'cancelled')}>
                      Cancel
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <div className="empty">No orders in this view.</div> : null}
      </div>

      {showImport ? (
        <Modal title="Import from confirmation" wide onClose={() => !importing && setShowImport(false)}>
          <p className="hint" style={{ marginTop: 0 }}>
            Paste the retailer order confirmation URL. Pick a gift-card order group to auto-fill the weighted discount,
            or enter a percent manually. Group selection overrides any manual percent.
          </p>
          <div className="form-grid">
            <label className="full">
              Confirmation page URL
              <input
                placeholder="https://"
                value={importUrl}
                onChange={(event) => setImportUrl(event.target.value)}
                disabled={importing}
              />
            </label>
            <label className="full">
              Gift card order group
              <select
                value={importGroupId}
                disabled={importing}
                onChange={(event) => {
                  const next = event.target.value
                  setImportGroupId(next)
                  setImportPreview(null)
                  if (next) {
                    const group = openOrderGroups.find((item) => String(item.id) === next)
                    if (group) setDiscountPercent(String(group.discountPercent))
                  }
                }}
              >
                <option value="">None — enter discount manually</option>
                {openOrderGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name} · {group.cardCount} card{group.cardCount === 1 ? '' : 's'} ·{' '}
                    {group.discountPercent}% off · {money(group.faceTotal, currency)} face
                  </option>
                ))}
              </select>
              {selectedImportGroup ? (
                <span className="hint">
                  Cards: {selectedImportGroup.cards.map((card) => `${card.retailer} (${card.discountPercent}%)`).join(', ')}
                </span>
              ) : (
                <span className="hint">Build groups on Capital → gift cards → Add to order</span>
              )}
            </label>
            <label>
              Gift card discount %
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={discountLocked ? String(selectedImportGroup?.discountPercent ?? discountPercent) : discountPercent}
                onChange={(event) => setDiscountPercent(event.target.value)}
                disabled={importing || discountLocked}
              />
              <span className="hint">
                {discountLocked
                  ? 'Locked to the selected order group’s weighted discount.'
                  : '0 = face value. 10 = you paid 90¢ on the dollar.'}
              </span>
            </label>
            <label>
              Effective rate
              <div className="num">{(100 - discountRate).toFixed(1)}%</div>
            </label>
          </div>

          {importPreview ? (
            <div className="import-preview">
              <div className="section-title" style={{ marginTop: 18 }}>
                <h3>Preview</h3>
              </div>
              <div className="form-grid">
                <label>
                  Supplier
                  <div>{importPreview.supplier || '—'}</div>
                </label>
                <label>
                  Order #
                  <div className="num">{importPreview.vendorOrderNumber || '—'}</div>
                </label>
                <label>
                  Tracking
                  <div className="num">{importPreview.trackingNumber || '—'}</div>
                </label>
                <label>
                  Discount applied
                  <div>{importPreview.discountPercent}%</div>
                </label>
                <label>
                  Page merchandise
                  <div className="num">{money(importPreview.listMerchandiseTotal, currency)}</div>
                </label>
                <label>
                  Your merchandise spend
                  <div className="num">{money(importPreview.merchandiseTotal, currency)}</div>
                </label>
                <label>
                  Page freight
                  <div className="num">{money(importPreview.listFreightCost, currency)}</div>
                </label>
                <label>
                  Your freight spend
                  <div className="num">{money(importPreview.freightCost, currency)}</div>
                </label>
                <label>
                  Page total
                  <div className="num">{money(importPreview.listGrandTotal, currency)}</div>
                </label>
                <label>
                  Your total spend
                  <div className="num">{money(importPreview.grandTotal, currency)}</div>
                </label>
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table>
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Item</th>
                      <th>Qty</th>
                      <th>Page cost</th>
                      <th>Your cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importPreview.items.map((item, index) => (
                      <tr key={`${item.sku}-${index}`}>
                        <td className="num">{item.sku}</td>
                        <td>{item.productName}</td>
                        <td className="num">{number(item.quantity)}</td>
                        <td className="num">{money(item.listUnitCost, currency)}</td>
                        <td className="num">{money(item.unitCost, currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {importPreview.warnings.length ? (
                <ul className="import-warnings">
                  {importPreview.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <div className="modal-actions">
            <button className="btn ghost" disabled={importing} onClick={() => setShowImport(false)}>
              Cancel
            </button>
            <button
              className="btn ghost"
              disabled={importing || !importUrl.trim()}
              onClick={() => void runImportScrape()}
            >
              {importing ? 'Scraping…' : importPreview ? 'Scrape again' : 'Scrape page'}
            </button>
            {importPreview ? (
              <button className="btn primary" disabled={importing} onClick={openScrapedInForm}>
                Review & save
              </button>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {showForm ? (
        <Modal title={editingId ? 'Edit order' : 'New order'} wide onClose={() => setShowForm(false)}>
          <div className="form-grid">
            <label>
              Order / PO
              <input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
            </label>
            <label>
              Supplier
              <input value={form.supplier} onChange={(event) => setForm({ ...form, supplier: event.target.value })} />
            </label>
            <label>
              Vendor order #
              <input
                value={form.vendorOrderNumber}
                onChange={(event) => setForm({ ...form, vendorOrderNumber: event.target.value })}
              />
            </label>
            <label>
              Order date
              <input
                type="date"
                value={form.orderedAt}
                onChange={(event) => setForm({ ...form, orderedAt: event.target.value })}
              />
            </label>
            <label>
              ETA
              <input type="date" value={form.eta} onChange={(event) => setForm({ ...form, eta: event.target.value })} />
            </label>
            <label>
              Freight
              <input
                type="number"
                value={form.freightCost}
                onChange={(event) => setForm({ ...form, freightCost: event.target.value })}
              />
            </label>
            <label className="full">
              Tracking number
              <input
                value={form.trackingNumber}
                onChange={(event) => setForm({ ...form, trackingNumber: event.target.value })}
              />
              {detectedCarrier ? <div className="hint">Detected carrier: {detectedCarrier}</div> : null}
            </label>
            <label className="full">
              Order confirmation page
              <input
                placeholder="https://"
                value={form.confirmationUrl}
                onChange={(event) => setForm({ ...form, confirmationUrl: event.target.value })}
              />
            </label>
            <label>
              Funded by source
              <select
                value={form.fundedAccountId}
                onChange={(event) => setForm({ ...form, fundedAccountId: event.target.value })}
              >
                <option value="">Choose source</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Funded by deal
              <select
                value={form.fundedDealId}
                onChange={(event) => setForm({ ...form, fundedDealId: event.target.value })}
              >
                <option value="">None (draw source on receive)</option>
                {openDeals.map((deal) => (
                  <option key={deal.id} value={deal.id}>
                    {deal.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="full">
              Notes
              <input value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
          <div className="section-title" style={{ marginTop: 18 }}>
            <h3>Line items</h3>
            <button className="btn small ghost" onClick={() => setForm({ ...form, items: [...form.items, emptyItem()] })}>
              Add line
            </button>
          </div>
          <div className="line-items">
            {form.items.map((item, index) => (
              <div className="line" key={index}>
                <input
                  list="sku-list"
                  placeholder="SKU"
                  value={item.sku}
                  onChange={(event) => fillFromProduct(index, event.target.value)}
                />
                <input
                  placeholder="Product name"
                  value={item.productName}
                  onChange={(event) => {
                    const items = [...form.items]
                    items[index] = { ...item, productName: event.target.value }
                    setForm({ ...form, items })
                  }}
                />
                <input
                  type="number"
                  placeholder="Qty"
                  value={item.quantity}
                  onChange={(event) => {
                    const items = [...form.items]
                    items[index] = { ...item, quantity: Number(event.target.value) }
                    setForm({ ...form, items })
                  }}
                />
                <input
                  type="number"
                  placeholder="Unit cost"
                  value={item.unitCost}
                  onChange={(event) => {
                    const items = [...form.items]
                    items[index] = { ...item, unitCost: Number(event.target.value) }
                    setForm({ ...form, items })
                  }}
                />
                <button
                  className="btn small danger"
                  onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== index) })}
                >
                  X
                </button>
              </div>
            ))}
          </div>
          <datalist id="sku-list">
            {products.map((product) => (
              <option key={product.id} value={product.sku}>
                {product.name}
              </option>
            ))}
          </datalist>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setShowForm(false)}>
              Cancel
            </button>
            <button className="btn primary" onClick={save}>
              Save order
            </button>
          </div>
        </Modal>
      ) : null}

      {detail ? (
        <Modal title={`Order ${detail.reference}`} wide onClose={() => setDetail(null)}>
          <div className="form-grid">
            <label>
              Supplier
              <div>{detail.supplier}</div>
            </label>
            <label>
              Vendor order #
              <div>{detail.vendorOrderNumber || '—'}</div>
            </label>
            <label>
              Status
              <div>
                <span className={`badge ${badge(detail.status)}`}>{detail.status}</span>
              </div>
            </label>
            <label>
              Ordered
              <div>{when(detail.orderedAt)}</div>
            </label>
            <label>
              Tracking
              <div className="num">{detail.trackingNumber || '—'}</div>
              {detail.carrier ? <div className="hint">{carrierLabel(detail.carrier)}</div> : null}
            </label>
            <label>
              Last location
              <div>{detail.lastLocation || 'Not scanned yet'}</div>
              {detail.lastCheckedAt ? <div className="hint">Checked {when(detail.lastCheckedAt)}</div> : null}
            </label>
            <label className="full">
              Confirmation page
              <div>{detail.confirmationUrl || '—'}</div>
            </label>
          </div>
          <div className="table-wrap" style={{ marginTop: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {detail.items.map((item) => (
                  <tr key={item.id}>
                    <td className="num">{item.sku}</td>
                    <td>{item.productName}</td>
                    <td className="num">{number(item.quantity)}</td>
                    <td className="num">{money(item.unitCost, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="modal-actions">
            <button
              className="btn ghost"
              onClick={() => {
                setForm(fromOrder(detail))
                setEditingId(detail.id)
                setDetail(null)
                setShowForm(true)
              }}
            >
              Edit
            </button>
            {detail.confirmationUrl ? (
              <button className="btn ghost" onClick={() => void window.api.openOrderUrl(detail.confirmationUrl)}>
                Open confirmation
              </button>
            ) : null}
            <button className="btn primary" onClick={() => setDetail(null)}>
              Close
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
