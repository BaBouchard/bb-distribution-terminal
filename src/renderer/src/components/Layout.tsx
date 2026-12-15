import { useEffect, useState, type JSX, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  Boxes,
  ClipboardList,
  Landmark,
  LayoutDashboard,
  Search,
  Settings
} from 'lucide-react'
import type { PageId } from '@shared/types'

const NAV: { id: PageId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'capital', label: 'Gift cards', icon: Landmark },
  { id: 'deals', label: 'Deals', icon: ArrowLeftRight },
  { id: 'sourcing', label: 'Sourcing', icon: Search },
  { id: 'settings', label: 'Settings', icon: Settings }
]

export function Layout({
  page,
  title,
  companyName,
  onNavigate,
  children
}: {
  page: PageId
  title: string
  companyName: string
  onNavigate: (page: PageId) => void
  children: ReactNode
}): JSX.Element {
  const [clock, setClock] = useState(new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">BB</div>
          <div className="brand-copy">
            <div className="kicker">Operations</div>
            <h1>Terminal</h1>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                className={`nav-btn ${page === item.id || (item.id === 'capital' && page === 'gift_cards') || (item.id === 'inventory' && page === 'inventory_sku') ? 'active' : ''}`}
                onClick={() => onNavigate(item.id)}
              >
                <Icon size={16} />
                {item.label}
              </button>
            )
          })}
        </nav>
        <div className="sidebar-foot">{companyName}</div>
      </aside>
      <section className="main">
        <header className="topbar">
          <h2>{title}</h2>
          <div className="topbar-right">
            {import.meta.env.VITE_WEB ? <span className="dev-pill">Web dev</span> : null}
            <div className="clock">{clock.toLocaleString()}</div>
          </div>
        </header>
        <div className="content">{children}</div>
      </section>
    </div>
  )
}
