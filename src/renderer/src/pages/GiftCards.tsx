import { useMemo, useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, whenTime } from '../lib/format'
import type {
  CapitalAccount,
  GiftCard,
  GiftCardInput,
  GiftCardOrderGroup,
  GiftCardStatus
} from '@shared/types'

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
    discountPercent: 0,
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
  orderGroups,
  currency,
  onBack,
  onRefresh,
  embedded = false
}: {
  account: CapitalAccount
  cards: GiftCard[]
  orderGroups: GiftCardOrderGroup[]
  currency: string
  onBack: () => void
  onRefresh: () => Promise<void>
  embedded?: boolean
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('retailer')
  const [statusFilter, setStatusFilter] = useState<'all' | GiftCardStatus>('active')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ id?: number; value: GiftCardInput } | null>(null)
  const [assigning, setAssigning] = useState<GiftCard | null>(null)
  const [assignMode, setAssignMode] = useState<'existing' | 'new'>('existing')
  const [assignGroupId, setAssignGroupId] = useState('')
  const [newGroupName, setNewGroupName] = useState('')

  const groupById = useMemo(() => {
    const map = new Map<number, GiftCardOrderGroup>()
    for (const group of orderGroups) map.set(group.id, group)
    return map
  }, [orderGroups])

  const openGroups = useMemo(
    () => orderGroups.filter((group) => group.status === 'open'),
    [orderGroups]
  )

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return cards
      .filter((card) => {
        if (statusFilter !== 'all' && card.status !== statusFilter) return false
        if (!q) return true
        const groupName = card.orderGroupId ? groupById.get(card.orderGroupId)?.name || '' : ''
        const hay = `${card.retailer} ${card.code} ${card.pin} ${card.notes} ${groupName}`.toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => compareCards(a, b, sort))
  }, [cards, query, sort, statusFilter, groupById])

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
        balance: Number(editing.value.balance),
        discountPercent: Number(editing.value.discountPercent) || 0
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

  function openAssign(card: GiftCard): void {
    setAssigning(card)
    setError('')
    setNewGroupName(`${card.retailer} order`)
    if (openGroups.length) {
      setAssignMode('existing')
      setAssignGroupId(String(openGroups[0].id))
    } else {
      setAssignMode('new')
      setAssignGroupId('')
    }
  }

  async function submitAssign(): Promise<void> {
    if (!assigning) return
    setError('')
    let result
    if (assignMode === 'new') {
      result = await window.api.createGiftCardOrderGroupAndAdd(assigning.id, newGroupName.trim())
    } else {
      if (!assignGroupId) {
        setError('Pick an order group')
        return
      }
      result = await window.api.addGiftCardToOrderGroup(assigning.id, Number(assignGroupId))
    }
    if (!result.ok) {
      setError(result.error || 'Could not add card to order group')
      return
    }
    setAssigning(null)
    await onRefresh()
  }

  async function removeFromGroup(cardId: number): Promise<void> {
    const result = await window.api.removeGiftCardFromOrderGroup(cardId)
    if (!result.ok) {
      setError(result.error || 'Could not remove from order group')
      return
    }
    await onRefresh()
  }

  async function removeGroup(id: number): Promise<void> {
    if (!window.confirm('Delete this order group? Cards stay on the desk, just ungrouped.')) return
    const result = await window.api.deleteGiftCardOrderGroup(id)
    if (!result.ok) {
      setError(result.error || 'Could not delete order group')
      return
    }
    await onRefresh()
  }

  return (
    <>
      <div className="toolbar" style={embedded ? { marginTop: 18 } : undefined}>
        {embedded ? null : (
          <button className="btn ghost" onClick={onBack}>
            ← Capital
          </button>
        )}
        {embedded ? null : <div className="badge">{account.name}</div>}
        <input
          className="search"
          placeholder="Search retailer, code, notes, order group"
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
          <div className="hint">{embedded ? 'Balance still on the cards' : 'Rolls up to this capital source'}</div>
        </article>
        <article className="card metric">
          <div className="label">Cards shown</div>
          <div className="value">{rows.length}</div>
          <div className="hint">{cards.length} total on file</div>
        </article>
        <article className="card metric">
          <div className="label">Open order groups</div>
          <div className="value">{openGroups.length}</div>
          <div className="hint">Bundle cards for import discounts</div>
        </article>
      </div>

      {openGroups.length ? (
        <article className="card" style={{ marginTop: 14 }}>
          <div className="section-title">
            <h3>Order groups</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Cards</th>
                  <th>Face total</th>
                  <th>Discount</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {openGroups.map((group) => (
                  <tr key={group.id}>
                    <td>
                      <strong>{group.name}</strong>
                      <div className="hint">
                        {group.cards.map((card) => card.retailer).join(', ') || 'Empty'}
                      </div>
                    </td>
                    <td className="num">{group.cardCount}</td>
                    <td className="num">{money(group.faceTotal, currency)}</td>
                    <td className="num">{group.discountPercent}%</td>
                    <td>
                      <button className="btn small danger" onClick={() => void removeGroup(group.id)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ) : null}

      {error ? <p className="error">{error}</p> : null}

      <div className="table-wrap" style={{ marginTop: 14 }}>
        <table>
          <thead>
            <tr>
              <th>Retailer</th>
              <th>Code</th>
              <th>PIN</th>
              <th>Balance</th>
              <th>Disc %</th>
              <th>Order group</th>
              <th>Expires</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((card) => {
              const group = card.orderGroupId ? groupById.get(card.orderGroupId) : null
              return (
                <tr key={card.id}>
                  <td>
                    <strong>{card.retailer}</strong>
                    <div className="hint">{whenTime(card.createdAt)}</div>
                  </td>
                  <td className="num">{card.code || '—'}</td>
                  <td className="num">{card.pin || '—'}</td>
                  <td className="num">{money(card.balance, currency)}</td>
                  <td className="num">{card.discountPercent}%</td>
                  <td>{group ? group.name : '—'}</td>
                  <td>{card.expiresAt || '—'}</td>
                  <td>
                    <span className={`badge gift-status-${card.status}`}>{card.status}</span>
                  </td>
                  <td>
                    <div className="row-actions">
                      {card.status === 'active' ? (
                        <button className="btn small primary" onClick={() => openAssign(card)}>
                          Add to order
                        </button>
                      ) : null}
                      {card.orderGroupId ? (
                        <button className="btn small ghost" onClick={() => void removeFromGroup(card.id)}>
                          Ungroup
                        </button>
                      ) : null}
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
                              discountPercent: card.discountPercent,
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
              )
            })}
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
              Bought at discount %
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={editing.value.discountPercent}
                onChange={(event) =>
                  setEditing({
                    ...editing,
                    value: { ...editing.value, discountPercent: Number(event.target.value) || 0 }
                  })
                }
              />
              <span className="hint">10 = paid 90¢ on the dollar for this card</span>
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

      {assigning ? (
        <Modal title={`Add ${assigning.retailer} to order`} onClose={() => setAssigning(null)}>
          <p className="hint" style={{ marginTop: 0 }}>
            Order groups bundle gift cards you plan to spend on one retailer order. Import from confirmation can then
            auto-fill the weighted discount %.
          </p>
          <div className="form-grid">
            <label className="full">
              Destination
              <select
                value={assignMode}
                onChange={(event) => setAssignMode(event.target.value as 'existing' | 'new')}
              >
                <option value="existing" disabled={!openGroups.length}>
                  Existing order group
                </option>
                <option value="new">Create new order group</option>
              </select>
            </label>
            {assignMode === 'existing' ? (
              <label className="full">
                Order group
                <select value={assignGroupId} onChange={(event) => setAssignGroupId(event.target.value)}>
                  {openGroups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name} · {group.cardCount} card{group.cardCount === 1 ? '' : 's'} ·{' '}
                      {group.discountPercent}% · {money(group.faceTotal, currency)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="full">
                New group name
                <input
                  value={newGroupName}
                  onChange={(event) => setNewGroupName(event.target.value)}
                  placeholder="e.g. Best Buy Mar 12"
                />
              </label>
            )}
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setAssigning(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={() => void submitAssign()}>
              Add to order
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
