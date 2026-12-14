import { useCallback, useEffect, useState, type JSX } from 'react'
import { Layout } from './components/Layout'
import { Capital } from './pages/Capital'
import { Dashboard } from './pages/Dashboard'
import { Deals } from './pages/Deals'
import { GiftCards } from './pages/GiftCards'
import { Inventory } from './pages/Inventory'
import { InventorySku } from './pages/InventorySku'
import { Orders } from './pages/Orders'
import { SettingsPage } from './pages/Settings'
import { Sourcing } from './pages/Sourcing'
import type {
  CapitalAccount,
  CapitalEvent,
  DashboardData,
  Deal,
  GiftCard,
  GiftCardOrderGroup,
  Order,
  PageId,
  Product,
  Settings
} from '@shared/types'

const TITLES: Record<PageId, string> = {
  dashboard: 'Command dashboard',
  inventory: 'Inventory desk',
  inventory_sku: 'SKU units',
  orders: 'Orders',
  capital: 'Capital desk',
  gift_cards: 'Gift card desk',
  deals: 'Working capital deals',
  sourcing: 'Sourcing desk',
  settings: 'Terminal settings'
}

const emptyDashboard: DashboardData = {
  availableCapital: 0,
  workingCapital: 0,
  totalCapital: 0,
  inventoryUnits: 0,
  inventoryValue: 0,
  inventoryResellValue: 0,
  inventoryExpectedProfit: 0,
  inventoryUnpricedUnits: 0,
  inventorySkus: 0,
  inboundCount: 0,
  inboundUnits: 0,
  inboundValue: 0,
  openDeals: 0,
  lowStockCount: 0,
  recentActivity: [],
  capitalByAccount: [],
  shipmentPins: []
}

export default function App(): JSX.Element {
  const [page, setPage] = useState<PageId>('dashboard')
  const [giftCardsAccountId, setGiftCardsAccountId] = useState<number | null>(null)
  const [inventorySkuId, setInventorySkuId] = useState<number | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData>(emptyDashboard)
  const [products, setProducts] = useState<Product[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [accounts, setAccounts] = useState<CapitalAccount[]>([])
  const [events, setEvents] = useState<CapitalEvent[]>([])
  const [giftCards, setGiftCards] = useState<GiftCard[]>([])
  const [giftCardOrderGroups, setGiftCardOrderGroups] = useState<GiftCardOrderGroup[]>([])
  const [settings, setSettings] = useState<Settings>({
    companyName: 'BB Distribution',
    currency: 'USD',
    trackingApiKey: '',
    darkMode: false
  })
  const [dbPath, setDbPath] = useState('')
  const [bootError, setBootError] = useState('')

  const refresh = useCallback(async () => {
    const [
      dash,
      productList,
      orderList,
      dealList,
      accountList,
      eventList,
      giftCardList,
      giftCardGroupList,
      settingsResult,
      pathResult
    ] = await Promise.all([
      window.api.getDashboard(),
      window.api.listProducts(),
      window.api.listOrders(),
      window.api.listDeals(),
      window.api.listAccounts(),
      window.api.listCapitalEvents(),
      window.api.listGiftCards(),
      window.api.listGiftCardOrderGroups(),
      window.api.getSettings(),
      window.api.getDbPath()
    ])

    const failed = [
      dash,
      productList,
      orderList,
      dealList,
      accountList,
      eventList,
      giftCardList,
      giftCardGroupList,
      settingsResult,
      pathResult
    ].find((result) => !result.ok)
    if (failed && !failed.ok) {
      setBootError(failed.error || 'Could not load the terminal books')
      return
    }

    setDashboard(dash.data)
    setProducts(productList.data)
    setOrders(orderList.data)
    setDeals(dealList.data)
    setAccounts(accountList.data)
    setEvents(eventList.data)
    setGiftCards(giftCardList.data)
    setGiftCardOrderGroups(giftCardGroupList.data)
    setSettings(settingsResult.data)
    setDbPath(pathResult.data)
    setBootError('')
  }, [])

  useEffect(() => {
    void refresh()
    return window.api.onBooksUpdated(() => {
      void refresh()
    })
  }, [refresh])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = settings.darkMode ? 'dark' : 'light'
    root.style.colorScheme = settings.darkMode ? 'dark' : 'light'
  }, [settings.darkMode])

  const giftAccount =
    accounts.find((account) => account.id === giftCardsAccountId) ||
    accounts.find((account) => account.kind === 'gift_card') ||
    null

  const accountGiftCards = giftAccount
    ? giftCards.filter((card) => card.accountId === giftAccount.id)
    : []

  const inventorySku = products.find((product) => product.id === inventorySkuId) || null

  return (
    <Layout page={page} title={TITLES[page]} companyName={settings.companyName} onNavigate={setPage}>
      {bootError ? <p className="error">{bootError}</p> : null}
      {page === 'dashboard' ? (
        <Dashboard
          data={dashboard}
          currency={settings.currency}
          darkMode={settings.darkMode}
          onRefreshTracking={async () => {
            await window.api.refreshAllOrders()
            await refresh()
          }}
        />
      ) : null}
      {page === 'inventory' ? (
        <Inventory
          products={products}
          currency={settings.currency}
          onRefresh={refresh}
          onOpenSku={(productId) => {
            setInventorySkuId(productId)
            setPage('inventory_sku')
          }}
        />
      ) : null}
      {page === 'inventory_sku' && inventorySku ? (
        <InventorySku
          product={inventorySku}
          currency={settings.currency}
          onBack={() => setPage('inventory')}
          onRefresh={refresh}
        />
      ) : null}
      {page === 'inventory_sku' && !inventorySku ? (
        <div className="card">
          <p className="hint">SKU not found.</p>
          <button className="btn primary" onClick={() => setPage('inventory')}>
            Back to Inventory
          </button>
        </div>
      ) : null}
      {page === 'orders' ? (
        <Orders
          orders={orders}
          products={products}
          deals={deals}
          accounts={accounts}
          orderGroups={giftCardOrderGroups}
          currency={settings.currency}
          onRefresh={refresh}
        />
      ) : null}
      {page === 'capital' ? (
        <Capital
          dashboard={dashboard}
          accounts={accounts}
          events={events}
          currency={settings.currency}
          onRefresh={refresh}
          onOpenGiftCards={(accountId) => {
            setGiftCardsAccountId(accountId)
            setPage('gift_cards')
          }}
        />
      ) : null}
      {page === 'gift_cards' && giftAccount ? (
        <GiftCards
          account={giftAccount}
          cards={accountGiftCards}
          orderGroups={giftCardOrderGroups}
          currency={settings.currency}
          onBack={() => setPage('capital')}
          onRefresh={refresh}
        />
      ) : null}
      {page === 'gift_cards' && !giftAccount ? (
        <div className="card">
          <p className="hint">No gift card capital source yet. Add one on the Capital desk.</p>
          <button className="btn primary" onClick={() => setPage('capital')}>
            Back to Capital
          </button>
        </div>
      ) : null}
      {page === 'deals' ? (
        <Deals deals={deals} accounts={accounts} currency={settings.currency} onRefresh={refresh} />
      ) : null}
      {page === 'sourcing' ? <Sourcing currency={settings.currency} /> : null}
      {page === 'settings' ? <SettingsPage settings={settings} dbPath={dbPath} onRefresh={refresh} /> : null}
    </Layout>
  )
}
