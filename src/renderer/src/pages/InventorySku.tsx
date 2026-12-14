import { useEffect, useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, number, whenTime } from '../lib/format'
import type { InventoryUnit, Product } from '@shared/types'

export function InventorySku({
  product,
  currency,
  onBack,
  onRefresh
}: {
  product: Product
  currency: string
  onBack: () => void
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [units, setUnits] = useState<InventoryUnit[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [qty, setQty] = useState('1')
  const [unitCost, setUnitCost] = useState('0')
  const [notes, setNotes] = useState('')
  const [sale, setSale] = useState<{ qty: string; price: string } | null>(null)
  const [editingUnit, setEditingUnit] = useState<{ id: number; unitCost: string; notes: string } | null>(
    null
  )
  const [resell, setResell] = useState(String(product.unitPrice))
  const [savingResell, setSavingResell] = useState(false)

  useEffect(() => {
    setResell(String(product.unitPrice))
  }, [product.id, product.unitPrice])

  async function loadUnits(): Promise<void> {
    setLoading(true)
    const result = await window.api.listInventoryUnits(product.id)
    setLoading(false)
    if (!result.ok || !result.data) {
      setError(result.error || 'Could not load units')
      return
    }
    setUnits(result.data)
    setError('')
  }

  useEffect(() => {
    void loadUnits()
  }, [product.id])

  const byCost = useMemo(() => {
    const map = new Map<number, number>()
    for (const unit of units) {
      map.set(unit.unitCost, (map.get(unit.unitCost) || 0) + 1)
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0])
  }, [units])

  async function addUnits(): Promise<void> {
    setError('')
    const result = await window.api.addInventoryUnits({
      productId: product.id,
      quantity: Number(qty),
      unitCost: Number(unitCost),
      notes
    })
    if (!result.ok) {
      setError(result.error || 'Could not add units')
      return
    }
    setAdding(false)
    setQty('1')
    setUnitCost('0')
    setNotes('')
    await onRefresh()
    await loadUnits()
  }

  async function saveUnit(): Promise<void> {
    if (!editingUnit) return
    const result = await window.api.updateInventoryUnit(
      editingUnit.id,
      Number(editingUnit.unitCost),
      editingUnit.notes
    )
    if (!result.ok) {
      setError(result.error || 'Could not update unit')
      return
    }
    setEditingUnit(null)
    await onRefresh()
    await loadUnits()
  }

  async function removeUnit(id: number): Promise<void> {
    if (!window.confirm('Remove this unit from on-hand inventory?')) return
    const result = await window.api.deleteInventoryUnit(id)
    if (!result.ok) {
      setError(result.error || 'Could not delete unit')
      return
    }
    await onRefresh()
    await loadUnits()
  }

  async function saveResell(): Promise<void> {
    const next = Number(resell)
    if (!Number.isFinite(next) || next < 0) {
      setResell(String(product.unitPrice))
      setError('Estimated resell must be zero or more')
      return
    }
    if (Math.abs(next - product.unitPrice) < 0.000001) {
      setResell(String(product.unitPrice))
      return
    }
    setSavingResell(true)
    const result = await window.api.upsertProduct(
      {
        sku: product.sku,
        name: product.name,
        category: product.category,
        unitPrice: next,
        location: product.location,
        reorderPoint: product.reorderPoint,
        notes: product.notes
      },
      product.id
    )
    setSavingResell(false)
    if (!result.ok) {
      setResell(String(product.unitPrice))
      setError(result.error || 'Could not save estimated resell')
      return
    }
    setError('')
    await onRefresh()
  }

  const expectedProfit = product.unitPrice > 0 ? product.totalPrice - product.totalCost : null

  async function submitSale(): Promise<void> {
    if (!sale) return
    const result = await window.api.recordSale(product.id, Number(sale.qty), Number(sale.price))
    if (!result.ok) {
      setError(result.error || 'Sale failed')
      return
    }
    setSale(null)
    await onRefresh()
    await loadUnits()
  }

  return (
    <>
      <div className="toolbar">
        <button className="btn ghost" onClick={onBack}>
          ← Inventory
        </button>
        <div className="badge">{product.sku}</div>
        <button className="btn primary" onClick={() => setAdding(true)}>
          Add units
        </button>
        <button
          className="btn ghost"
          onClick={() => setSale({ qty: '1', price: String(product.unitPrice) })}
          disabled={!units.length}
        >
          Sell
        </button>
      </div>

      <div className="metrics" style={{ marginTop: 12 }}>
        <article className="card metric">
          <div className="label">On hand</div>
          <div className="value">{number(units.length)}</div>
          <div className="hint">{product.name}</div>
        </article>
        <article className="card metric">
          <div className="label">Total cost</div>
          <div className="value">{money(product.totalCost, currency)}</div>
          <div className="hint">
            Avg {money(product.unitCost, currency)} / unit
          </div>
        </article>
        <article className="card metric">
          <div className="label">Est. resell / unit</div>
          <input
            className="cell-input"
            type="number"
            min={0}
            step={0.01}
            value={resell}
            disabled={savingResell}
            aria-label={`Estimated resell for ${product.sku}`}
            onChange={(event) => setResell(event.target.value)}
            onBlur={() => void saveResell()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
            style={{ marginTop: 10 }}
          />
          <div className="hint">
            {product.quantity
              ? `${money(product.totalPrice, currency)} across ${number(product.quantity)} on hand`
              : 'What you expect to sell one unit for'}
          </div>
        </article>
        <article className="card metric">
          <div className="label">Expected profit</div>
          <div
            className={`value ${expectedProfit === null || expectedProfit === 0 ? '' : expectedProfit > 0 ? 'profit' : 'loss'}`}
          >
            {expectedProfit === null ? '—' : money(expectedProfit, currency)}
          </div>
          <div className="hint">
            {expectedProfit === null ? 'Set an estimated resell' : 'Resell minus cost of units on hand'}
          </div>
        </article>
      </div>

      {byCost.length ? (
        <article className="card" style={{ marginTop: 14 }}>
          <div className="section-title">
            <h3>Cost layers</h3>
          </div>
          <div className="cost-layer-row">
            {byCost.map(([cost, count]) => (
              <span key={cost} className="badge">
                {number(count)} × {money(cost, currency)}
              </span>
            ))}
          </div>
        </article>
      ) : null}

      {error ? <p className="error">{error}</p> : null}

      <div className="table-wrap" style={{ marginTop: 14 }}>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Unit cost</th>
              <th>Added</th>
              <th>Notes</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {units.map((unit, index) => (
              <tr key={unit.id}>
                <td className="num">{index + 1}</td>
                <td className="num">{money(unit.unitCost, currency)}</td>
                <td>{whenTime(unit.createdAt)}</td>
                <td>{unit.notes || '—'}</td>
                <td>
                  <div className="row-actions">
                    <button
                      className="btn small ghost"
                      onClick={() =>
                        setEditingUnit({
                          id: unit.id,
                          unitCost: String(unit.unitCost),
                          notes: unit.notes
                        })
                      }
                    >
                      Edit
                    </button>
                    <button className="btn small danger" onClick={() => void removeUnit(unit.id)}>
                      Remove
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!loading && !units.length ? (
              <tr>
                <td colSpan={5} className="hint">
                  No units on hand. Add units at whatever cost you paid for each batch.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {adding ? (
        <Modal title={`Add units · ${product.sku}`} onClose={() => setAdding(false)}>
          <p className="hint" style={{ marginTop: 0 }}>
            Creates one inventory row per unit at the same cost (e.g. 12 units bought at $8.50 each).
          </p>
          <div className="form-grid">
            <label>
              Quantity
              <input type="number" min={1} step={1} value={qty} onChange={(event) => setQty(event.target.value)} />
            </label>
            <label>
              Cost per unit
              <input
                type="number"
                min={0}
                step={0.01}
                value={unitCost}
                onChange={(event) => setUnitCost(event.target.value)}
              />
            </label>
            <label className="full">
              Notes
              <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="PO #, vendor, etc." />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className="btn primary" onClick={() => void addUnits()}>
              Add units
            </button>
          </div>
        </Modal>
      ) : null}

      {editingUnit ? (
        <Modal title="Edit unit cost" onClose={() => setEditingUnit(null)}>
          <div className="form-grid">
            <label>
              Unit cost
              <input
                type="number"
                value={editingUnit.unitCost}
                onChange={(event) => setEditingUnit({ ...editingUnit, unitCost: event.target.value })}
              />
            </label>
            <label className="full">
              Notes
              <input
                value={editingUnit.notes}
                onChange={(event) => setEditingUnit({ ...editingUnit, notes: event.target.value })}
              />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setEditingUnit(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={() => void saveUnit()}>
              Save
            </button>
          </div>
        </Modal>
      ) : null}

      {sale ? (
        <Modal title={`Record sale · ${product.sku}`} onClose={() => setSale(null)}>
          <p className="hint" style={{ marginTop: 0 }}>
            Removes the oldest on-hand units first (FIFO).
          </p>
          <div className="form-grid">
            <label>
              Quantity
              <input value={sale.qty} onChange={(event) => setSale({ ...sale, qty: event.target.value })} />
            </label>
            <label>
              Unit sell price
              <input value={sale.price} onChange={(event) => setSale({ ...sale, price: event.target.value })} />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setSale(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={() => void submitSale()}>
              Post sale
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
