import { useState, type JSX } from 'react'
import type { Settings } from '@shared/types'

export function SettingsPage({
  settings,
  dbPath,
  onRefresh
}: {
  settings: Settings
  dbPath: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [form, setForm] = useState(settings)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  async function save(): Promise<void> {
    setError('')
    const result = await window.api.saveSettings(form)
    if (!result.ok) {
      setError(result.error || 'Could not save settings')
      return
    }
    setSaved(true)
    await onRefresh()
    window.setTimeout(() => setSaved(false), 1800)
  }

  return (
    <div className="split">
      <article className="card">
        <div className="section-title">
          <h3>Company</h3>
        </div>
        <div className="stack">
          <label>
            Company name
            <input value={form.companyName} onChange={(event) => setForm({ ...form, companyName: event.target.value })} />
          </label>
          <label>
            Currency
            <select value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value })}>
              <option value="USD">USD</option>
              <option value="CAD">CAD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
            </select>
          </label>
          {error ? <p className="error">{error}</p> : null}
          <div>
            <button className="btn primary" onClick={save}>
              Save settings
            </button>
            {saved ? <span style={{ marginLeft: 12, color: 'var(--ok)' }}>Saved</span> : null}
          </div>
        </div>
      </article>
      <article className="card">
        <div className="section-title">
          <h3>Local data</h3>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.6 }}>
          This terminal stores everything on this PC. No cloud account is required. Back up the file below if you want a
          copy of your books.
        </p>
        <p className="num" style={{ fontSize: 12, wordBreak: 'break-all' }}>
          {dbPath}
        </p>
      </article>
    </div>
  )
}
