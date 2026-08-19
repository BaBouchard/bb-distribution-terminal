import { useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, number } from '../lib/format'
import type { Product, ProductInput } from '@shared/types'

const emptyProduct = (): ProductInput => ({
  sku: '',
  name: '',
  category: '',
  unitCost: 0,
  unitPrice: 0,
  quantity: 0,
  location: '',
  reorderPoint: 0,
  notes: ''
})

export function Inventory({
  products,
  currency,
  onRefresh
}: {
  products: Product[]
  currency: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ id?: number; value: ProductInput } | null>(null)
  const [sale, setSale] = useState<{ product: Product; qty: string; price: string } | null>(null)
  const [adjust, setAdjust] = useState<{ product: Product; delta: string; note: string } | null>(null)

  const rows = useMemo(() => {
    return products.filter((product) => {
      const hay = `${product.sku} ${product.name} ${product.category} ${product.location}`.toLowerCase()
      const matches = hay.includes(query.trim().toLowerCase())
      const low = !lowOnly || product.quantity <= product.reorderPoint
      return matches && low
    })
  }, [products, query, lowOnly])

  async function saveProduct(): Promise<void> {
    if (!editing) return
    setError('')
    const result = await window.api.upsertProduct(editing.value, editing.id)
    if (!result.ok) {
      setError(result.error || 'Could not save product')
      return
    }
    setEditing(null)
    await onRefresh()
  }

  async function remove(id: number): Promise<void> {
    if (!window.confirm('Remove this SKU from inventory?')) return
    const result = await window.api.deleteProduct(id)
    if (!result.ok) setError(result.error || 'Could not delete')
    await onRefresh()
  }

  async function submitSale(): Promise<void> {
    if (!sale) return
    const result = await window.api.recordSale(sale.product.id, Number(sale.qty), Number(sale.price))
    if (!result.ok) {
      setError(result.error || 'Sale failed')
      return
    }
    setSale(null)
    await onRefresh()
  }

  async function submitAdjust(): Promise<void> {
    if (!adjust) return
    const result = await window.api.adjustStock(adjust.product.id, Number(adjust.delta), adjust.note)
    if (!result.ok) {
      setError(result.error || 'Adjustment failed')
      return
    }
    setAdjust(null)
    await onRefresh()
  }

  return (
    <>
      <div className="toolbar">
        <input
          className="search"
          placeholder="Search SKU, name, category, location"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button className={`btn ghost ${lowOnly ? 'primary' : ''}`} onClick={() => setLowOnly((v) => !v)}>
          Low stock
        </button>
        <button
          className="btn primary"
          onClick={() => setEditing({ value: emptyProduct() })}
        >
          Add product
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Name</th>
              <th>Category</th>
              <th>Qty</th>
              <th>Cost</th>
              <th>Price</th>
              <th>Value</th>
              <th>Location</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((product) => (
              <tr key={product.id}>
                <td className="num">{product.sku}</td>
                <td>{product.name}</td>
                <td>{product.category}</td>
                <td className={`num ${product.quantity <= product.reorderPoint ? 'low' : ''}`}>
                  {number(product.quantity)}
                </td>
                <td className="num">{money(product.unitCost, currency)}</td>
                <td className="num">{money(product.unitPrice, currency)}</td>
                <td className="num">{money(product.quantity * product.unitCost, currency)}</td>
                <td>{product.location}</td>
                <td>
                  <button className="btn small ghost" onClick={() => setSale({ product, qty: '1', price: String(product.unitPrice) })}>
                    Sell
                  </button>{' '}
                  <button className="btn small ghost" onClick={() => setAdjust({ product, delta: '0', note: '' })}>
                    Adjust
                  </button>{' '}
                  <button
                    className="btn small ghost"
                    onClick={() =>
                      setEditing({
                        id: product.id,
                        value: {
                          sku: product.sku,
                          name: product.name,
                          category: product.category,
                          unitCost: product.unitCost,
                          unitPrice: product.unitPrice,
                          quantity: product.quantity,
                          location: product.location,
                          reorderPoint: product.reorderPoint,
                          notes: product.notes
                        }
                      })
                    }
                  >
                    Edit
                  </button>{' '}
                  <button className="btn small danger" onClick={() => remove(product.id)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <div className="empty">No inventory matches this filter.</div> : null}
      </div>

      {editing ? (
        <Modal title={editing.id ? 'Edit product' : 'Add product'} onClose={() => setEditing(null)}>
          <div className="form-grid">
            <label>
              SKU
              <input
                value={editing.value.sku}
                onChange={(event) => setEditing({ ...editing, value: { ...editing.value, sku: event.target.value } })}
              />
            </label>
            <label>
              Name
              <input
                value={editing.value.name}
                onChange={(event) => setEditing({ ...editing, value: { ...editing.value, name: event.target.value } })}
              />
            </label>
            <label>
              Category
              <input
                value={editing.value.category}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, category: event.target.value } })
                }
              />
            </label>
            <label>
              Location
              <input
                value={editing.value.location}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, location: event.target.value } })
                }
              />
            </label>
            <label>
              Unit cost
              <input
                type="number"
                value={editing.value.unitCost}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, unitCost: Number(event.target.value) } })
                }
              />
            </label>
            <label>
              Unit price
              <input
                type="number"
                value={editing.value.unitPrice}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, unitPrice: Number(event.target.value) } })
                }
              />
            </label>
            <label>
              Quantity
              <input
                type="number"
                value={editing.value.quantity}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, quantity: Number(event.target.value) } })
                }
              />
            </label>
            <label>
              Reorder point
              <input
                type="number"
                value={editing.value.reorderPoint}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, reorderPoint: Number(event.target.value) } })
                }
              />
            </label>
            <label className="full">
              Notes
              <textarea
                value={editing.value.notes}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, notes: event.target.value } })
                }
              />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={saveProduct}>
              Save
            </button>
          </div>
        </Modal>
      ) : null}

      {sale ? (
        <Modal title={`Record sale · ${sale.product.sku}`} onClose={() => setSale(null)}>
          <div className="form-grid">
            <label>
              Quantity
              <input value={sale.qty} onChange={(event) => setSale({ ...sale, qty: event.target.value })} />
            </label>
            <label>
              Unit price
              <input value={sale.price} onChange={(event) => setSale({ ...sale, price: event.target.value })} />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setSale(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={submitSale}>
              Post sale
            </button>
          </div>
        </Modal>
      ) : null}

      {adjust ? (
        <Modal title={`Adjust stock · ${adjust.product.sku}`} onClose={() => setAdjust(null)}>
          <div className="form-grid">
            <label>
              Delta (+/-)
              <input value={adjust.delta} onChange={(event) => setAdjust({ ...adjust, delta: event.target.value })} />
            </label>
            <label>
              Note
              <input value={adjust.note} onChange={(event) => setAdjust({ ...adjust, note: event.target.value })} />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setAdjust(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={submitAdjust}>
              Apply
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
