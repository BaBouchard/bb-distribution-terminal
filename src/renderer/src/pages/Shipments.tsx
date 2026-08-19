import { useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, number, when } from '../lib/format'
import type { Deal, Product, Shipment, ShipmentItemInput, ShipmentStatus } from '@shared/types'

const STATUS_FLOW: ShipmentStatus[] = ['ordered', 'in_transit', 'arrived', 'received']

function badge(status: string): string {
  if (status === 'received') return 'ok'
  if (status === 'cancelled') return 'danger'
  if (status === 'arrived') return 'warn'
  return 'info'
}

const emptyItem = (): ShipmentItemInput => ({
  sku: '',
  productName: '',
  quantity: 1,
  unitCost: 0,
  productId: null
})

export function Shipments({
  shipments,
  products,
  deals,
  currency,
  onRefresh
}: {
  shipments: Shipment[]
  products: Product[]
  deals: Deal[]
  currency: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({
    reference: '',
    supplier: '',
    eta: '',
    freightCost: '0',
    fundedDealId: '',
    notes: '',
    items: [emptyItem()]
  })

  const rows = useMemo(() => {
    return shipments.filter((shipment) =>
      filter === 'all' ? true : shipment.status !== 'received' && shipment.status !== 'cancelled'
    )
  }, [shipments, filter])

  async function advance(shipment: Shipment, status: ShipmentStatus): Promise<void> {
    setError('')
    const result =
      status === 'received'
        ? await window.api.receiveShipment(shipment.id)
        : await window.api.updateShipmentStatus(shipment.id, status)
    if (!result.ok) setError(result.error || 'Could not update shipment')
    await onRefresh()
  }

  async function create(): Promise<void> {
    setError('')
    const result = await window.api.createShipment({
      reference: form.reference,
      supplier: form.supplier,
      eta: form.eta,
      freightCost: Number(form.freightCost),
      fundedDealId: form.fundedDealId ? Number(form.fundedDealId) : null,
      notes: form.notes,
      items: form.items.filter((item) => item.sku && item.productName)
    })
    if (!result.ok) {
      setError(result.error || 'Could not create shipment')
      return
    }
    setCreating(false)
    setForm({
      reference: '',
      supplier: '',
      eta: '',
      freightCost: '0',
      fundedDealId: '',
      notes: '',
      items: [emptyItem()]
    })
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
          Open inbound
        </button>
        <button className={`btn ghost ${filter === 'all' ? 'primary' : ''}`} onClick={() => setFilter('all')}>
          All shipments
        </button>
        <button className="btn primary" onClick={() => setCreating(true)}>
          New inbound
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
              <th>ETA</th>
              <th>Units</th>
              <th>Merchandise</th>
              <th>Freight</th>
              <th>Funding</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((shipment) => {
              const units = shipment.items.reduce((sum, item) => sum + item.quantity, 0)
              const next = STATUS_FLOW[STATUS_FLOW.indexOf(shipment.status) + 1]
              return (
                <tr key={shipment.id}>
                  <td className="num">{shipment.reference}</td>
                  <td>{shipment.supplier}</td>
                  <td>
                    <span className={`badge ${badge(shipment.status)}`}>{shipment.status.replace('_', ' ')}</span>
                  </td>
                  <td>{when(shipment.eta)}</td>
                  <td className="num">{number(units)}</td>
                  <td className="num">{money(shipment.merchandiseValue, currency)}</td>
                  <td className="num">{money(shipment.freightCost, currency)}</td>
                  <td>{shipment.fundedDealId ? `Deal #${shipment.fundedDealId}` : 'Available cash'}</td>
                  <td>
                    {next ? (
                      <button className="btn small primary" onClick={() => advance(shipment, next)}>
                        Mark {next.replace('_', ' ')}
                      </button>
                    ) : null}{' '}
                    {shipment.status !== 'received' && shipment.status !== 'cancelled' ? (
                      <button className="btn small danger" onClick={() => advance(shipment, 'cancelled')}>
                        Cancel
                      </button>
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <div className="empty">No inbound shipments in this view.</div> : null}
      </div>

      {creating ? (
        <Modal title="New inbound shipment" wide onClose={() => setCreating(false)}>
          <div className="form-grid">
            <label>
              Reference
              <input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} />
            </label>
            <label>
              Supplier
              <input value={form.supplier} onChange={(event) => setForm({ ...form, supplier: event.target.value })} />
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
            <label>
              Funded by
              <select
                value={form.fundedDealId}
                onChange={(event) => setForm({ ...form, fundedDealId: event.target.value })}
              >
                <option value="">Available cash on receipt</option>
                {openDeals.map((deal) => (
                  <option key={deal.id} value={deal.id}>
                    {deal.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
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
            <button className="btn ghost" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button className="btn primary" onClick={create}>
              Create inbound
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
