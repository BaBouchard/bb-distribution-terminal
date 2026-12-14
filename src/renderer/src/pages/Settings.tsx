import { useEffect, useState, type JSX } from 'react'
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

  useEffect(() => {
    setForm(settings)
  }, [settings])

  async function save(next: Settings = form): Promise<void> {
    setError('')
    const result = await window.api.saveSettings(next)
    if (!result.ok) {
      setError(result.error || 'Could not save settings')
      return
    }
    setSaved(true)
    await onRefresh()
    window.setTimeout(() => setSaved(false), 1800)
  }

  async function toggleDarkMode(): Promise<void> {
    const next = { ...form, darkMode: !form.darkMode }
    setForm(next)
    // Apply instantly while save completes.
    document.documentElement.dataset.theme = next.darkMode ? 'dark' : 'light'
    document.documentElement.style.colorScheme = next.darkMode ? 'dark' : 'light'
    await save(next)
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
          <div className="theme-row">
            <div>
              <div className="theme-label">Appearance</div>
              <div className="hint">Dusk is blue-gray. Night is deeper blue and purple.</div>
            </div>
            <div className="theme-control">
              <span className={`theme-side ${!form.darkMode ? 'active' : ''}`}>Dusk</span>
              <button
                type="button"
                className={`theme-toggle ${form.darkMode ? 'on' : ''}`}
                role="switch"
                aria-checked={form.darkMode}
                aria-label="Toggle night appearance"
                onClick={() => void toggleDarkMode()}
              >
                <span className="theme-toggle-knob" />
              </button>
              <span className={`theme-side ${form.darkMode ? 'active' : ''}`}>Night</span>
            </div>
          </div>
          <p className="hint" style={{ margin: 0 }}>
            Package tracking uses 17TRACK in the background (same as their website). No API key needed — tracking
            numbers are checked in batch automatically.
          </p>
          {error ? <p className="error">{error}</p> : null}
          <div>
            <button className="btn primary" onClick={() => void save()}>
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
