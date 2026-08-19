import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import {
  adjustStock,
  closeDeal,
  createShipment,
  deleteProduct,
  deposit,
  getDashboard,
  getDbPath,
  getSettings,
  initDatabase,
  listCapitalEvents,
  listDeals,
  listProducts,
  listShipments,
  openDeal,
  receiveShipment,
  recordSale,
  saveSettings,
  updateShipmentStatus,
  upsertProduct,
  withdraw
} from './database'
import type { DealInput, ProductInput, Settings, ShipmentInput, ShipmentStatus } from '../shared/types'

function wrap<T>(fn: () => T): { ok: true; data: T } | { ok: false; error: string } {
  try {
    return { ok: true, data: fn() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unexpected error' }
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
  ipcMain.handle('shipments:list', () => wrap(() => listShipments()))
  ipcMain.handle('shipments:create', (_event, input: ShipmentInput) => wrap(() => createShipment(input)))
  ipcMain.handle('shipments:status', (_event, id: number, status: ShipmentStatus) =>
    wrap(() => updateShipmentStatus(id, status))
  )
  ipcMain.handle('shipments:receive', (_event, id: number) => wrap(() => receiveShipment(id)))
  ipcMain.handle('deals:list', () => wrap(() => listDeals()))
  ipcMain.handle('deals:open', (_event, input: DealInput) => wrap(() => openDeal(input)))
  ipcMain.handle('deals:close', (_event, id: number, actualReturn: number) =>
    wrap(() => closeDeal(id, actualReturn))
  )
  ipcMain.handle('capital:list', () => wrap(() => listCapitalEvents()))
  ipcMain.handle('capital:deposit', (_event, amount: number, note: string) => wrap(() => deposit(amount, note)))
  ipcMain.handle('capital:withdraw', (_event, amount: number, note: string) => wrap(() => withdraw(amount, note)))
  ipcMain.handle('app:dbPath', () => wrap(() => getDbPath()))

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
