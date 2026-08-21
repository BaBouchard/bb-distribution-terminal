import { useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, whenTime } from '../lib/format'
import type { CapitalAccount, GiftCard, GiftCardInput, GiftCardStatus } from '@shared/types'

type SortKey = 'retailer' | 'balance_desc' | 'balance_asc' | 'expires' | 'newest' | 'status'

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'retailer', label: 'Retailer A–Z' },
  { id: 'balance_desc', label: 'Balance high → low' },
  { id: 'balance_asc', label: 'Balance low → high' },
  { id: 'expires', label: 'Expires soonest' },
  { id: 'newest', label: 'Newest first' },
  { id: 'status', label: 'Status' }
]

const STATUSES: { id: GiftCardStatus; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'spent', label: 'Spent' },
  { id: 'expired', label: 'Expired' }
]

function emptyCard(accountId: number): GiftCardInput {
  return {
    accountId,
    retailer: '',
    code: '',
    pin: '',
    balance: 0,
    faceValue: null,
    purchasedAt: '',
    expiresAt: '',
    status: 'active',
    notes: ''
  }
}

function compareCards(a: GiftCard, b: GiftCard, sort: SortKey): number {
  switch (sort) {
    case 'balance_desc':
      return b.balance - a.balance
    case 'balance_asc':
      return a.balance - b.balance
    case 'expires': {
      const ae = a.expiresAt || '9999-12-31'
      const be = b.expiresAt || '9999-12-31'
      return ae.localeCompare(be) || b.balance - a.balance
    }
    case 'newest':
      return b.createdAt.localeCompare(a.createdAt)
    case 'status':
      return a.status.localeCompare(b.status) || a.retailer.localeCompare(b.retailer)
    case 'retailer':
    default:
      return a.retailer.localeCompare(b.retailer) || b.balance - a.balance
  }
}

export function GiftCards({
  account,
  cards,
  currency,
  onBack,
  onRefresh
}: {
  account: CapitalAccount
  cards: GiftCard[]
  currency: string
  onBack: () => void
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('retailer')
  const [statusFilter, setStatusFilter] = useState<'all' | GiftCardStatus>('active')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ id?: number; value: GiftCardInput } | null>(null)

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return cards
      .filter((card) => {
        if (statusFilter !== 'all' && card.status !== statusFilter) return false
        if (!q) return true
        const hay = `${card.retailer} ${card.code} ${card.pin} ${card.notes}`.toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => compareCards(a, b, sort))
  }, [cards, query, sort, statusFilter])

  const activeTotal = cards
    .filter((card) => card.status === 'active')
    .reduce((sum, card) => sum + card.balance, 0)

  async function saveCard(): Promise<void> {
    if (!editing) return
    setError('')
    const result = await window.api.upsertGiftCard(
      {
        ...editing.value,
        accountId: account.id,
        purchasedAt: editing.value.purchasedAt || null,
        expiresAt: editing.value.expiresAt || null,
        faceValue:
          editing.value.faceValue === null || Number.isNaN(Number(editing.value.faceValue))
            ? null
            : Number(editing.value.faceValue),
        balance: Number(editing.value.balance)
      },
      editing.id
    )
    if (!result.ok) {
      setError(result.error || 'Could not save gift card')
      return
    }
    setEditing(null)
    await onRefresh()
  }

  async function remove(id: number): Promise<void> {
    if (!window.confirm('Remove this gift card from the desk?')) return
    const result = await window.api.deleteGiftCard(id)
    if (!result.ok) {
      setError(result.error || 'Could not delete gift card')
      return
    }
    await onRefresh()
  }

  return (
    <>
      <div className="toolbar">
        <button className="btn ghost" onClick={onBack}>
          ← Capital
        </button>
        <div className="badge">{account.name}</div>
        <input
          className="search"
          placeholder="Search retailer, code, notes"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
          {SORTS.map((item) => (
            <option key={item.id} value={item.id}>
              Sort: {item.label}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as 'all' | GiftCardStatus)}
        >
          <option value="all">All statuses</option>
          {STATUSES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <button className="btn primary" onClick={() => setEditing({ value: emptyCard(account.id) })}>
          Add gift card
        </button>
      </div>

      <div className="metrics" style={{ marginTop: 12 }}>
        <article className="card metric">
          <div className="label">Active balance</div>
          <div className="value">{money(activeTotal, currency)}</div>
          <div className="hint">Rolls up to this capital source</div>
        </article>
        <article className="card metric">
          <div className="label">Cards shown</div>
          <div className="value">{rows.length}</div>
          <div className="hint">{cards.length} total on file</div>
        </article>
        <article className="card metric">
          <div className="label">Source available</div>
          <div className="value">{money(account.available, currency)}</div>
          <div className="hint">Synced from active cards</div>
        </article>
      </div>

      {error ? <p className="error">{error}</p> : null}

      <div className="table-wrap" style={{ marginTop: 14 }}>
        <table>
          <thead>
            <tr>
              <th>Retailer</th>
              <th>Code</th>
              <th>PIN</th>
              <th>Balance</th>
              <th>Face</th>
              <th>Expires</th>
              <th>Status</th>
              <th>Notes</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((card) => (
              <tr key={card.id}>
                <td>
                  <strong>{card.retailer}</strong>
                  <div className="hint">{whenTime(card.createdAt)}</div>
                </td>
                <td className="num">{card.code || '—'}</td>
                <td className="num">{card.pin || '—'}</td>
                <td className="num">{money(card.balance, currency)}</td>
                <td className="num">{card.faceValue == null ? '—' : money(card.faceValue, currency)}</td>
                <td>{card.expiresAt || '—'}</td>
                <td>
                  <span className={`badge gift-status-${card.status}`}>{card.status}</span>
                </td>
                <td>{card.notes || '—'}</td>
                <td>
                  <div className="row-actions">
                    <button
                      className="btn small ghost"
                      onClick={() =>
                        setEditing({
                          id: card.id,
                          value: {
                            accountId: card.accountId,
                            retailer: card.retailer,
                            code: card.code,
                            pin: card.pin,
                            balance: card.balance,
                            faceValue: card.faceValue,
                            purchasedAt: card.purchasedAt || '',
                            expiresAt: card.expiresAt || '',
                            status: card.status,
                            notes: card.notes
                          }
                        })
                      }
                    >
                      Edit
                    </button>
                    <button className="btn small danger" onClick={() => void remove(card.id)}>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td colSpan={9} className="hint">
                  No gift cards match. Add one to start tracking balances here.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {editing ? (
        <Modal title={editing.id ? 'Edit gift card' : 'Add gift card'} onClose={() => setEditing(null)}>
          <div className="form-grid">
            <label>
              Retailer
              <input
                value={editing.value.retailer}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, retailer: event.target.value } })
                }
              />
            </label>
            <label>
              Status
              <select
                value={editing.value.status}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    value: { ...editing.value, status: event.target.value as GiftCardStatus }
                  })
                }
              >
                {STATUSES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Code
              <input
                value={editing.value.code}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, code: event.target.value } })
                }
              />
            </label>
            <label>
              PIN
              <input
                value={editing.value.pin}
                onChange={(event) =>
                  setEditing({ ...editing, value: { ...editing.value, pin: event.target.value } })
                }
              />
            </label>
            <label>
              Balance
              <input
                type="number"
                value={editing.value.balance}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    value: { ...editing.value, balance: Number(event.target.value) }
                  })
                }
              />
            </label>
            <label>
              Face value
              <input
                type="number"
                value={editing.value.faceValue ?? ''}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    value: {
                      ...editing.value,
                      faceValue: event.target.value === '' ? null : Number(event.target.value)
                    }
                  })
                }
              />
            </label>
            <label>
              Purchased
              <input
                type="date"
                value={editing.value.purchasedAt || ''}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    value: { ...editing.value, purchasedAt: event.target.value }
                  })
                }
              />
            </label>
            <label>
              Expires
              <input
                type="date"
                value={editing.value.expiresAt || ''}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    value: { ...editing.value, expiresAt: event.target.value }
                  })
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
            <button className="btn primary" onClick={() => void saveCard()}>
              Save card
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
