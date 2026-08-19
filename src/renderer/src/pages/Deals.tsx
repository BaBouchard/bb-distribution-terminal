import { useState, type JSX } from 'react'
import { Modal } from '../components/Modal'
import { money, when } from '../lib/format'
import type { CapitalAccount, Deal } from '@shared/types'

export function Deals({
  deals,
  accounts,
  currency,
  onRefresh
}: {
  deals: Deal[]
  accounts: CapitalAccount[]
  currency: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [creating, setCreating] = useState(false)
  const [closing, setClosing] = useState<Deal | null>(null)
  const [actualReturn, setActualReturn] = useState('')
  const [returnAccountId, setReturnAccountId] = useState('')
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    name: '',
    counterparty: '',
    capitalAllocated: '',
    expectedReturn: '',
    fundedAccountId: '',
    notes: ''
  })

  async function openDeal(): Promise<void> {
    setError('')
    const result = await window.api.openDeal({
      name: form.name,
      counterparty: form.counterparty,
      capitalAllocated: Number(form.capitalAllocated),
      expectedReturn: form.expectedReturn ? Number(form.expectedReturn) : null,
      fundedAccountId: form.fundedAccountId ? Number(form.fundedAccountId) : null,
      notes: form.notes
    })
    if (!result.ok) {
      setError(result.error || 'Could not open deal')
      return
    }
    setCreating(false)
    setForm({ name: '', counterparty: '', capitalAllocated: '', expectedReturn: '', fundedAccountId: '', notes: '' })
    await onRefresh()
  }

  async function closeDeal(): Promise<void> {
    if (!closing) return
    setError('')
    const result = await window.api.closeDeal(
      closing.id,
      Number(actualReturn),
      returnAccountId ? Number(returnAccountId) : closing.fundedAccountId
    )
    if (!result.ok) {
      setError(result.error || 'Could not close deal')
      return
    }
    setClosing(null)
    setActualReturn('')
    await onRefresh()
  }

  return (
    <>
      <div className="toolbar">
        <div className="badge warn">{deals.filter((deal) => deal.status === 'open').length} open</div>
        <button className="btn primary" onClick={() => setCreating(true)}>
          Open deal
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Deal</th>
              <th>Counterparty</th>
              <th>Allocated</th>
              <th>Expected</th>
              <th>Actual</th>
              <th>Status</th>
              <th>Opened</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {deals.map((deal) => (
              <tr key={deal.id}>
                <td>{deal.name}</td>
                <td>{deal.counterparty}</td>
                <td className="num">{money(deal.capitalAllocated, currency)}</td>
                <td className="num">{deal.expectedReturn == null ? '—' : money(deal.expectedReturn, currency)}</td>
                <td className="num">{deal.actualReturn == null ? '—' : money(deal.actualReturn, currency)}</td>
                <td>
                  <span className={`badge ${deal.status === 'open' ? 'warn' : 'ok'}`}>{deal.status}</span>
                </td>
                <td>{when(deal.openedAt)}</td>
                <td>
                  {deal.status === 'open' ? (
                    <button
                      className="btn small primary"
                      onClick={() => {
                        setClosing(deal)
                        setActualReturn(String(deal.expectedReturn ?? deal.capitalAllocated))
                        setReturnAccountId(deal.fundedAccountId ? String(deal.fundedAccountId) : '')
                      }}
                    >
                      Close
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating ? (
        <Modal title="Open working-capital deal" onClose={() => setCreating(false)}>
          <div className="form-grid">
            <label>
              Deal name
              <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label>
              Counterparty
              <input
                value={form.counterparty}
                onChange={(event) => setForm({ ...form, counterparty: event.target.value })}
              />
            </label>
            <label>
              Capital to allocate
              <input
                type="number"
                value={form.capitalAllocated}
                onChange={(event) => setForm({ ...form, capitalAllocated: event.target.value })}
              />
            </label>
            <label>
              Expected return
              <input
                type="number"
                value={form.expectedReturn}
                onChange={(event) => setForm({ ...form, expectedReturn: event.target.value })}
              />
            </label>
            <label className="full">
              Fund from source
              <select
                value={form.fundedAccountId}
                onChange={(event) => setForm({ ...form, fundedAccountId: event.target.value })}
              >
                <option value="">Default cash source</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} ({account.kind.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </label>
            <label className="full">
              Notes
              <textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button className="btn primary" onClick={openDeal}>
              Allocate capital
            </button>
          </div>
        </Modal>
      ) : null}

      {closing ? (
        <Modal title={`Close deal · ${closing.name}`} onClose={() => setClosing(null)}>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            Enter the cash that came back, including the original allocation. Working capital will be released and the
            difference hits available capital as profit or loss.
          </p>
          <label>
            Actual return
            <input value={actualReturn} onChange={(event) => setActualReturn(event.target.value)} />
          </label>
          <label>
            Return to source
            <select value={returnAccountId} onChange={(event) => setReturnAccountId(event.target.value)}>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setClosing(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={closeDeal}>
              Close deal
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
