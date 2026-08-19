import { useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, whenTime } from '../lib/format'
import type { CapitalEvent, DashboardData } from '@shared/types'

export function Capital({
  dashboard,
  events,
  currency,
  onRefresh
}: {
  dashboard: DashboardData
  events: CapitalEvent[]
  currency: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [mode, setMode] = useState<'deposit' | 'withdraw' | null>(null)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function submit(): Promise<void> {
    if (!mode) return
    setError('')
    const result =
      mode === 'deposit'
        ? await window.api.deposit(Number(amount), note)
        : await window.api.withdraw(Number(amount), note)
    if (!result.ok) {
      setError(result.error || 'Capital movement failed')
      return
    }
    setMode(null)
    setAmount('')
    setNote('')
    await onRefresh()
  }

  const total = Math.max(1, dashboard.totalCapital)
  const availablePct = (dashboard.availableCapital / total) * 100

  return (
    <>
      <div className="metrics">
        <article className="card metric">
          <div className="label">Total capital</div>
          <div className="value">{money(dashboard.totalCapital, currency)}</div>
          <div className="hint">Available + working</div>
        </article>
        <article className="card metric">
          <div className="label">Available</div>
          <div className="value">{money(dashboard.availableCapital, currency)}</div>
          <div className="hint">Ready to allocate or spend</div>
        </article>
        <article className="card metric">
          <div className="label">Working</div>
          <div className="value">{money(dashboard.workingCapital, currency)}</div>
          <div className="hint">Parked in live deals</div>
        </article>
        <article className="card metric">
          <div className="label">Inventory at cost</div>
          <div className="value">{money(dashboard.inventoryValue, currency)}</div>
          <div className="hint">Stock already bought</div>
        </article>
      </div>

      <div className="grid-2">
        <article className="card">
          <div className="section-title">
            <h3>Capital mix</h3>
            <div>
              <button className="btn small primary" onClick={() => setMode('deposit')}>
                Deposit
              </button>{' '}
              <button className="btn small ghost" onClick={() => setMode('withdraw')}>
                Withdraw
              </button>
            </div>
          </div>
          <div className="bar-track" style={{ height: 18 }}>
            <div className="bar-fill" style={{ width: `${availablePct}%` }} />
          </div>
          <div className="capital-split">
            <div className="capital-block">
              <div className="label">Available</div>
              <div className="amt">{money(dashboard.availableCapital, currency)}</div>
            </div>
            <div className="capital-block">
              <div className="label">Working</div>
              <div className="amt">{money(dashboard.workingCapital, currency)}</div>
            </div>
          </div>
          {error ? <p className="error">{error}</p> : null}
        </article>
        <article className="card">
          <div className="section-title">
            <h3>How this desk treats money</h3>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.6, margin: 0 }}>
            Available capital is cash you can still spend. Working capital is cash locked into a live deal. Receiving an
            inbound shipment paid from cash reduces available capital and raises inventory value. Closing a deal returns
            the actual proceeds to available capital and releases the working allocation.
          </p>
        </article>
      </div>

      <article className="card" style={{ marginTop: 14 }}>
        <div className="section-title">
          <h3>Ledger</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Kind</th>
                <th>Available Δ</th>
                <th>Working Δ</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td>{whenTime(event.createdAt)}</td>
                  <td>
                    <span className="badge">{event.kind.replace('_', ' ')}</span>
                  </td>
                  <td className="num">{money(event.availableDelta, currency)}</td>
                  <td className="num">{money(event.workingDelta, currency)}</td>
                  <td>{event.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      {mode ? (
        <Modal title={mode === 'deposit' ? 'Deposit capital' : 'Withdraw capital'} onClose={() => setMode(null)}>
          <div className="form-grid">
            <label>
              Amount
              <input value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
            <label>
              Note
              <input value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setMode(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={submit}>
              Post
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
