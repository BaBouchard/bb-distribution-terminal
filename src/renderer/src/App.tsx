import { useCallback, useEffect, useState, type JSX } from 'react'
import { Layout } from './components/Layout'
import { Capital } from './pages/Capital'
import { Dashboard } from './pages/Dashboard'
import { Deals } from './pages/Deals'
import { Inventory } from './pages/Inventory'
import { SettingsPage } from './pages/Settings'
import { Shipments } from './pages/Shipments'
import type {
  CapitalEvent,
  DashboardData,
  Deal,
  PageId,
  Product,
  Settings,
  Shipment
} from '@shared/types'

const TITLES: Record<PageId, string> = {
  dashboard: 'Command dashboard',
  inventory: 'Inventory desk',
  shipments: 'Inbound shipments',
  capital: 'Capital desk',
  deals: 'Working capital deals',
  settings: 'Terminal settings'
}

const emptyDashboard: DashboardData = {
  availableCapital: 0,
  workingCapital: 0,
  totalCapital: 0,
  inventoryUnits: 0,
  inventoryValue: 0,
  inventorySkus: 0,
  inboundCount: 0,
  inboundUnits: 0,
  inboundValue: 0,
  openDeals: 0,
  lowStockCount: 0,
  recentActivity: [],
  inventoryByCategory: [],
  inboundByStatus: []
}

export default function App(): JSX.Element {
  const [page, setPage] = useState<PageId>('dashboard')
  const [dashboard, setDashboard] = useState<DashboardData>(emptyDashboard)
  const [products, setProducts] = useState<Product[]>([])
  const [shipments, setShipments] = useState<Shipment[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [events, setEvents] = useState<CapitalEvent[]>([])
  const [settings, setSettings] = useState<Settings>({ companyName: 'BB Distribution', currency: 'USD' })
  const [dbPath, setDbPath] = useState('')
  const [bootError, setBootError] = useState('')

  const refresh = useCallback(async () => {
    const [
      dash,
      productList,
      shipmentList,
      dealList,
      eventList,
      settingsResult,
      pathResult
    ] = await Promise.all([
      window.api.getDashboard(),
      window.api.listProducts(),
      window.api.listShipments(),
      window.api.listDeals(),
      window.api.listCapitalEvents(),
      window.api.getSettings(),
      window.api.getDbPath()
    ])

    const failed = [dash, productList, shipmentList, dealList, eventList, settingsResult, pathResult].find(
      (result) => !result.ok
    )
    if (failed && !failed.ok) {
      setBootError(failed.error || 'Could not load the terminal books')
      return
    }

    setDashboard(dash.data)
    setProducts(productList.data)
    setShipments(shipmentList.data)
    setDeals(dealList.data)
    setEvents(eventList.data)
    setSettings(settingsResult.data)
    setDbPath(pathResult.data)
    setBootError('')
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <Layout page={page} title={TITLES[page]} companyName={settings.companyName} onNavigate={setPage}>
      {bootError ? <p className="error">{bootError}</p> : null}
      {page === 'dashboard' ? <Dashboard data={dashboard} currency={settings.currency} /> : null}
      {page === 'inventory' ? (
        <Inventory products={products} currency={settings.currency} onRefresh={refresh} />
      ) : null}
      {page === 'shipments' ? (
        <Shipments
          shipments={shipments}
          products={products}
          deals={deals}
          currency={settings.currency}
          onRefresh={refresh}
        />
      ) : null}
      {page === 'capital' ? (
        <Capital dashboard={dashboard} events={events} currency={settings.currency} onRefresh={refresh} />
      ) : null}
      {page === 'deals' ? <Deals deals={deals} currency={settings.currency} onRefresh={refresh} /> : null}
      {page === 'settings' ? <SettingsPage settings={settings} dbPath={dbPath} onRefresh={refresh} /> : null}
    </Layout>
  )
}
