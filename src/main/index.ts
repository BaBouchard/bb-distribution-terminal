import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import {
  applyTrackingUpdate,
  adjustAccount,
  adjustStock,
  closeDeal,
  createOrder,
  deleteAccount,
  deleteProduct,
  getDashboard,
  getDbPath,
  getSettings,
  initDatabase,
  listAccounts,
  listCapitalEvents,
  listDeals,
  listOrders,
  listProducts,
  listTrackableOrders,
  openDeal,
  receiveOrder,
  recordSale,
  saveSettings,
  updateOrder,
  updateOrderStatus,
  upsertAccount,
  upsertProduct
} from './database'
import { refreshAllTrackableOrders, refreshOrderTracking, trackingPageUrl } from './tracking'
import type {
  CapitalAccountInput,
  DealInput,
  OrderInput,
  OrderStatus,
  ProductInput,
  Settings
} from '../shared/types'

function wrap<T>(fn: () => T): { ok: true; data: T } | { ok: false; error: string } {
  try {
    return { ok: true, data: fn() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unexpected error' }
  }
}

async function wrapAsync<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fn() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unexpected error' }
  }
}

function broadcast(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send('books:updated')
  }
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b0f14',
    title: 'BB Distribution Terminal',
    icon: join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  window.on('ready-to-show', () => window.show())
  window.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  await initDatabase()

  ipcMain.handle('dashboard:get', () => wrap(() => getDashboard()))
  ipcMain.handle('settings:get', () => wrap(() => getSettings()))
  ipcMain.handle('settings:save', (_event, settings: Settings) => wrap(() => saveSettings(settings)))
  ipcMain.handle('products:list', () => wrap(() => listProducts()))
  ipcMain.handle('products:upsert', (_event, input: ProductInput, id?: number) =>
    wrap(() => upsertProduct(input, id))
  )
  ipcMain.handle('products:delete', (_event, id: number) => wrap(() => deleteProduct(id)))
  ipcMain.handle('products:adjust', (_event, id: number, delta: number, note: string) =>
    wrap(() => adjustStock(id, delta, note))
  )
  ipcMain.handle('products:sell', (_event, id: number, quantity: number, unitPrice: number) =>
    wrap(() => recordSale(id, quantity, unitPrice))
  )
  ipcMain.handle('orders:list', () => wrap(() => listOrders()))
  ipcMain.handle('orders:create', (_event, input: OrderInput) => wrap(() => createOrder(input)))
  ipcMain.handle('orders:update', (_event, id: number, input: OrderInput) => wrap(() => updateOrder(id, input)))
  ipcMain.handle('orders:status', (_event, id: number, status: OrderStatus) =>
    wrap(() => updateOrderStatus(id, status))
  )
  ipcMain.handle('orders:receive', (_event, id: number) => wrap(() => receiveOrder(id)))
  ipcMain.handle('orders:refresh', async (_event, id: number) =>
    wrapAsync(async () => {
      const order = listOrders().find((item) => item.id === id)
      if (!order) throw new Error('Order not found')
      const update = await refreshOrderTracking(order)
      applyTrackingUpdate(id, update)
      broadcast()
      return update
    })
  )
  ipcMain.handle('orders:refreshAll', async () =>
    wrapAsync(async () => {
      await refreshAllTrackableOrders()
      broadcast()
    })
  )
  ipcMain.handle('orders:openUrl', (_event, url: string) =>
    wrap(() => {
      const parsed = new URL(url)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Only http(s) confirmation pages can be opened')
      }
      void shell.openExternal(parsed.toString())
    })
  )
  ipcMain.handle('orders:trackingUrl', (_event, tracking: string, carrier: string) =>
    wrap(() => trackingPageUrl(tracking, carrier))
  )
  ipcMain.handle('deals:list', () => wrap(() => listDeals()))
  ipcMain.handle('deals:open', (_event, input: DealInput) => wrap(() => openDeal(input)))
  ipcMain.handle('deals:close', (_event, id: number, actualReturn: number, accountId?: number | null) =>
    wrap(() => closeDeal(id, actualReturn, accountId))
  )
  ipcMain.handle('accounts:list', () => wrap(() => listAccounts()))
  ipcMain.handle('accounts:upsert', (_event, input: CapitalAccountInput, id?: number) =>
    wrap(() => upsertAccount(input, id))
  )
  ipcMain.handle('accounts:delete', (_event, id: number) => wrap(() => deleteAccount(id)))
  ipcMain.handle('accounts:adjust', (_event, id: number, delta: number, note: string) =>
    wrap(() => adjustAccount(id, delta, note))
  )
  ipcMain.handle('capital:list', () => wrap(() => listCapitalEvents()))
  ipcMain.handle('app:dbPath', () => wrap(() => getDbPath()))

  createWindow()

  const poll = async (): Promise<void> => {
    if (listTrackableOrders().length === 0) return
    try {
      await refreshAllTrackableOrders()
      broadcast()
    } catch {
      // Keep the desk running if a carrier page is down.
    }
  }
  setTimeout(() => void poll(), 8000)
  setInterval(() => void poll(), 5 * 60 * 1000)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
