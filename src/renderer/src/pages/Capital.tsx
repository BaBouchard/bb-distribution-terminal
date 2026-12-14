import { useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, whenTime } from '../lib/format'
import type { CapitalAccount, CapitalEvent, CapitalKind, DashboardData } from '@shared/types'

const KINDS: { id: CapitalKind; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'gift_card', label: 'Gift card' },
  { id: 'line_of_credit', label: 'Line of credit' },
  { id: 'credit_card', label: 'Credit card' },
  { id: 'other', label: 'Other' }
]

function kindLabel(kind: string): string {
  return KINDS.find((item) => item.id === kind)?.label || kind
}

export function Capital({
  dashboard,
  accounts,
  events,
  currency,
  onRefresh,
  onOpenGiftCards
}: {
  dashboard: DashboardData
  accounts: CapitalAccount[]
  events: CapitalEvent[]
  currency: string
  onRefresh: () => Promise<void>
  onOpenGiftCards: (accountId: number) => void
}): JSX.Element {
  const [editing, setEditing] = useState<{
    id?: number
    name: string
    kind: CapitalKind
    available: string
    creditLimit: string
    notes: string
  } | null>(null)
  const [adjust, setAdjust] = useState<{ id: number; name: string; delta: string; note: string } | null>(null)
  const [error, setError] = useState('')

  async function saveAccount(): Promise<void> {
    if (!editing) return
    setError('')
    const result = await window.api.upsertAccount(
      {
        name: editing.name,
        kind: editing.kind,
        available: Number(editing.available),
        creditLimit: editing.creditLimit === '' ? null : Number(editing.creditLimit),
        notes: editing.notes
      },
      editing.id
    )
    if (!result.ok) {
      setError(result.error || 'Could not save source')
      return
    }
    setEditing(null)
    await onRefresh()
  }

  async function remove(id: number): Promise<void> {
    if (!window.confirm('Remove this capital source from the books?')) return
    const result = await window.api.deleteAccount(id)
    if (!result.ok) {
      setError(result.error || 'Could not delete source')
      return
    }
    await onRefresh()
  }

  async function submitAdjust(): Promise<void> {
    if (!adjust) return
    setError('')
    const result = await window.api.adjustAccount(adjust.id, Number(adjust.delta), adjust.note)
    if (!result.ok) {
      setError(result.error || 'Could not adjust source')
      return
    }
    setAdjust(null)
    await onRefresh()
  }

  const max = Math.max(1, ...accounts.map((account) => account.available))

  return (
    <>
      <div className="metrics">
        <article className="card metric">
          <div className="label">Available from sources</div>
          <div className="value">{money(dashboard.availableCapital, currency)}</div>
          <div className="hint">{accounts.length} capital source{accounts.length === 1 ? '' : 's'}</div>
        </article>
        <article className="card metric">
          <div className="label">Working</div>
          <div className="value">{money(dashboard.workingCapital, currency)}</div>
          <div className="hint">
            Inventory {money(dashboard.inventoryValue, currency)} + shipping {money(dashboard.inboundValue, currency)}
          </div>
        </article>
        <article className="card metric">
          <div className="label">Total capital</div>
          <div className="value">{money(dashboard.totalCapital, currency)}</div>
          <div className="hint">Available + inventory + shipping orders</div>
        </article>
        <article className="card metric">
          <div className="label">Inventory at cost</div>
          <div className="value">{money(dashboard.inventoryValue, currency)}</div>
          <div className="hint">Stock already bought</div>
        </article>
      </div>

      <div className="toolbar" style={{ marginTop: 14 }}>
        <div className="badge">Sources</div>
        <button
          className="btn primary"
          onClick={() =>
            setEditing({ name: '', kind: 'cash', available: '0', creditLimit: '', notes: '' })
          }
        >
          Add source
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}

      <div className="account-grid">
        {accounts.map((account) => (
          <article
            className={`card account-card ${account.kind === 'gift_card' ? 'account-card-link' : ''}`}
            key={account.id}
            onClick={
              account.kind === 'gift_card'
                ? () => onOpenGiftCards(account.id)
                : undefined
            }
            onKeyDown={
              account.kind === 'gift_card'
                ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onOpenGiftCards(account.id)
                    }
                  }
                : undefined
            }
            role={account.kind === 'gift_card' ? 'button' : undefined}
            tabIndex={account.kind === 'gift_card' ? 0 : undefined}
          >
            <div className="section-title">
              <h3>{account.name}</h3>
              <span className="badge">{kindLabel(account.kind)}</span>
            </div>
            <div className="account-amt">{money(account.available, currency)}</div>
            {account.kind === 'gift_card' ? (
              <div className="hint">Click to open gift card desk</div>
            ) : account.creditLimit != null ? (
              <div className="hint">Limit {money(account.creditLimit, currency)}</div>
            ) : (
              <div className="hint">{account.notes || 'No notes'}</div>
            )}
            <div className="bar-track" style={{ marginTop: 12 }}>
              <div
                className="bar-fill"
                style={{ width: `${Math.min(100, (account.available / max) * 100)}%` }}
              />
            </div>
            <div className="account-actions" onClick={(event) => event.stopPropagation()}>
              {account.kind === 'gift_card' ? (
                <button className="btn small primary" onClick={() => onOpenGiftCards(account.id)}>
                  Open cards
                </button>
              ) : (
                <button
                  className="btn small ghost"
                  onClick={() => setAdjust({ id: account.id, name: account.name, delta: '', note: '' })}
                >
                  Adjust
                </button>
              )}
              <button
                className="btn small ghost"
                onClick={() =>
                  setEditing({
                    id: account.id,
                    name: account.name,
                    kind: account.kind,
                    available: String(account.available),
                    creditLimit: account.creditLimit == null ? '' : String(account.creditLimit),
                    notes: account.notes
                  })
                }
              >
                Edit
              </button>
              <button className="btn small danger" onClick={() => remove(account.id)}>
                Delete
              </button>
            </div>
          </article>
        ))}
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

      {editing ? (
        <Modal title={editing.id ? 'Edit capital source' : 'Add capital source'} onClose={() => setEditing(null)}>
          <div className="form-grid">
            <label>
              Name
              <input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
            </label>
            <label>
              Type
              <select
                value={editing.kind}
                onChange={(event) => setEditing({ ...editing, kind: event.target.value as CapitalKind })}
              >
                {KINDS.map((kind) => (
                  <option key={kind.id} value={kind.id}>
                    {kind.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Available
              <input
                type="number"
                value={editing.available}
                disabled={editing.kind === 'gift_card' && Boolean(editing.id)}
                onChange={(event) => setEditing({ ...editing, available: event.target.value })}
              />
            </label>
            {editing.kind === 'gift_card' ? (
              <p className="hint full" style={{ margin: 0 }}>
                {editing.id
                  ? 'Available balance is the sum of active gift cards — open the card to manage it.'
                  : 'Optional opening amount becomes the first card. Manage more cards after you save.'}
              </p>
            ) : null}
            <label>
              Credit limit (optional)
              <input
                type="number"
                value={editing.creditLimit}
                onChange={(event) => setEditing({ ...editing, creditLimit: event.target.value })}
              />
            </label>
            <label className="full">
              Notes
              <textarea
                value={editing.notes}
                onChange={(event) => setEditing({ ...editing, notes: event.target.value })}
              />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={saveAccount}>
              Save source
            </button>
          </div>
        </Modal>
      ) : null}

      {adjust ? (
        <Modal title={`Adjust ${adjust.name}`} onClose={() => setAdjust(null)}>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            Positive amounts add to this source. Negative amounts pull from it.
          </p>
          <div className="form-grid">
            <label>
              Amount (+/-)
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
              Post
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
