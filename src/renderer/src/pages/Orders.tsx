import { useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, number, when } from '../lib/format'
import type { CapitalAccount, Deal, Order, OrderItemInput, OrderStatus, Product } from '@shared/types'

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

export function Orders({
  orders,
  products,
  deals,
  accounts,
  currency,
  onRefresh
}: {
  orders: Order[]
  products: Product[]
  deals: Deal[]
  accounts: CapitalAccount[]
  currency: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState(emptyForm())
  const [detail, setDetail] = useState<Order | null>(null)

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
    await onRefresh()
  }

  const [showForm, setShowForm] = useState(false)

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
          className="btn primary"
          onClick={() => {
            setEditingId(null)
            setForm(emptyForm())
            setShowForm(true)
          }}
        >
          New order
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
                <td className="num">{order.trackingNumber || '—'}</td>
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
            </label>
            <label>
              Last location
              <div>{detail.lastLocation || 'Not scanned yet'}</div>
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
