import { useEffect, useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, number } from '../lib/format'
import type { Product, ProductInput } from '@shared/types'

function productInput(product: Product, unitPrice = product.unitPrice): ProductInput {
  return {
    sku: product.sku,
    name: product.name,
    category: product.category,
    unitPrice,
    location: product.location,
    reorderPoint: product.reorderPoint,
    notes: product.notes
  }
}

function EstimatedResellInput({
  product,
  onSaved,
  onError
}: {
  product: Product
  onSaved: () => Promise<void>
  onError: (message: string) => void
}): JSX.Element {
  const [draft, setDraft] = useState(String(product.unitPrice))
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setDraft(String(product.unitPrice))
  }, [product.id, product.unitPrice])

  async function commit(): Promise<void> {
    const next = Number(draft)
    if (!Number.isFinite(next) || next < 0) {
      setDraft(String(product.unitPrice))
      onError('Estimated resell must be zero or more')
      return
    }
    if (Math.abs(next - product.unitPrice) < 0.000001) {
      setDraft(String(product.unitPrice))
      return
    }
    setBusy(true)
    const result = await window.api.upsertProduct(productInput(product, next), product.id)
    setBusy(false)
    if (!result.ok) {
      setDraft(String(product.unitPrice))
      onError(result.error || 'Could not save estimated resell')
      return
    }
    onError('')
    await onSaved()
  }

  return (
    <input
      className="cell-input"
      type="number"
      min={0}
      step={0.01}
      value={draft}
      disabled={busy}
      aria-label={`Estimated resell for ${product.sku}`}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => void commit()}
    />
  )
}

const emptyShell = (): ProductInput => ({
  sku: '',
  name: '',
  category: '',
  unitPrice: 0,
  location: '',
  reorderPoint: 0,
  notes: ''
})

export function Inventory({
  products,
  currency,
  onRefresh,
  onOpenSku
}: {
  products: Product[]
  currency: string
  onRefresh: () => Promise<void>
  onOpenSku: (productId: number) => void
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ id?: number; value: ProductInput } | null>(null)

  const rows = useMemo(() => {
    return products.filter((product) => {
      const hay = `${product.sku} ${product.name} ${product.category} ${product.location}`.toLowerCase()
      const matches = hay.includes(query.trim().toLowerCase())
      const low = !lowOnly || product.quantity <= product.reorderPoint
      return matches && low
    })
  }, [products, query, lowOnly])

  const totals = useMemo(() => {
    let cost = 0
    let valuedCost = 0
    let resell = 0
    let unpriced = 0
    for (const product of rows) {
      cost += product.totalCost
      if (product.unitPrice > 0) {
        resell += product.totalPrice
        valuedCost += product.totalCost
      } else {
        unpriced += product.quantity
      }
    }
    return { cost, resell, profit: resell - valuedCost, unpriced }
  }, [rows])

  async function saveProduct(): Promise<void> {
    if (!editing) return
    setError('')
    const result = await window.api.upsertProduct(editing.value, editing.id)
    if (!result.ok) {
      setError(result.error || 'Could not save SKU')
      return
    }
    setEditing(null)
    await onRefresh()
  }

  async function remove(id: number): Promise<void> {
    if (!window.confirm('Remove this SKU and all of its on-hand units?')) return
    const result = await window.api.deleteProduct(id)
    if (!result.ok) setError(result.error || 'Could not delete')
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
        <button className="btn primary" onClick={() => setEditing({ value: emptyShell() })}>
          Add SKU
        </button>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        Enter an estimated resell per unit on each SKU. Expected profit is that resell times quantity, minus what those units cost.
        {rows.length
          ? totals.unpriced
            ? ` This view: expected profit ${money(totals.profit, currency)} on priced stock. ${number(totals.unpriced)} unit${totals.unpriced === 1 ? '' : 's'} still need a resell estimate.`
            : ` This view: cost ${money(totals.cost, currency)}, resell ${money(totals.resell, currency)}, expected profit ${money(totals.profit, currency)}.`
          : ''}
      </p>
      {error ? <p className="error">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Name</th>
              <th>Category</th>
              <th>Qty</th>
              <th>Total cost</th>
              <th>Est. resell</th>
              <th>Expected profit</th>
              <th>Location</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((product) => (
              <tr
                key={product.id}
                className="inventory-row-link"
                onClick={() => onOpenSku(product.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpenSku(product.id)
                  }
                }}
                role="button"
                tabIndex={0}
              >
                <td className="num">
                  <strong className="sku-link">{product.sku}</strong>
                </td>
                <td>{product.name}</td>
                <td>{product.category}</td>
                <td className={`num ${product.quantity <= product.reorderPoint ? 'low' : ''}`}>
                  {number(product.quantity)}
                </td>
                <td className="num">{money(product.totalCost, currency)}</td>
                <td className="num" onClick={(event) => event.stopPropagation()}>
                  <EstimatedResellInput product={product} onSaved={onRefresh} onError={setError} />
                </td>
                <td className="num">
                  {product.unitPrice > 0 ? (
                    <span
                      className={
                        product.totalPrice - product.totalCost > 0
                          ? 'profit'
                          : product.totalPrice - product.totalCost < 0
                            ? 'loss'
                            : ''
                      }
                    >
                      {money(product.totalPrice - product.totalCost, currency)}
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td>{product.location}</td>
                <td onClick={(event) => event.stopPropagation()}>
                  <div className="row-actions">
                    <button className="btn small primary" onClick={() => onOpenSku(product.id)}>
                      Units
                    </button>
                    <button
                      className="btn small ghost"
                      onClick={() =>
                        setEditing({
                          id: product.id,
                          value: productInput(product)
                        })
                      }
                    >
                      Edit
                    </button>
                    <button className="btn small danger" onClick={() => void remove(product.id)}>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <div className="empty">No inventory matches this filter.</div> : null}
      </div>

      {editing ? (
        <Modal title={editing.id ? 'Edit SKU' : 'Add SKU'} onClose={() => setEditing(null)}>
          <p className="hint" style={{ marginTop: 0 }}>
            This creates the SKU shell only. Estimated resell is what you expect to sell one unit for. Add on-hand units, with their costs, on the SKU page after saving.
          </p>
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
              Estimated resell (each)
              <input
                type="number"
                value={editing.value.unitPrice}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, unitPrice: Number(event.target.value) } })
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
            <button className="btn primary" onClick={() => void saveProduct()}>
              Save SKU
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
