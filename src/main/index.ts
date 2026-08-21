import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import {
  configureDatabase,
  initDatabase,
  listTrackableOrders
} from '../server/database'
import { handleRpc } from '../server/rpc'
import { setConfirmationPageExtractor } from '../server/order-scrape'
import { setSeventeenTrackRestApiCollector } from '../server/tracking-scrape'
import { collectSeventeenTrackRestApi, extractConfirmationPage } from './hidden-browser'
import { refreshAllTrackableOrders, refreshOrderTrackingElectron } from './tracking-electron'

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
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

function broadcast(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send('books:updated')
  }
}

app.whenReady().then(async () => {
  // Use Electron's never-shown BrowserWindow for scrapes — no Chromium popup.
  setSeventeenTrackRestApiCollector(collectSeventeenTrackRestApi)
  setConfirmationPageExtractor(extractConfirmationPage)

  configureDatabase({
    userDataDir: app.getPath('userData'),
    wasmPath: app.isPackaged
      ? join(process.resourcesPath, 'sql-wasm.wasm')
      : join(app.getAppPath(), 'node_modules/sql.js/dist/sql-wasm.wasm')
  })
  await initDatabase()

  ipcMain.handle('rpc', (_event, method: string, args: unknown[]) =>
    handleRpc(method, args, {
      onMutate: broadcast,
      openExternal: (url) => {
        void shell.openExternal(url)
      },
      refreshOrderTracking: refreshOrderTrackingElectron
    })
  )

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
