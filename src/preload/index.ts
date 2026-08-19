import { contextBridge, ipcRenderer } from 'electron'
import type {
  CapitalAccountInput,
  DealInput,
  OrderInput,
  OrderStatus,
  ProductInput,
  Settings
} from '../shared/types'

const api = {
  getDashboard: () => ipcRenderer.invoke('dashboard:get'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings: Settings) => ipcRenderer.invoke('settings:save', settings),
  listProducts: () => ipcRenderer.invoke('products:list'),
  upsertProduct: (input: ProductInput, id?: number) => ipcRenderer.invoke('products:upsert', input, id),
  deleteProduct: (id: number) => ipcRenderer.invoke('products:delete', id),
  adjustStock: (id: number, delta: number, note: string) =>
    ipcRenderer.invoke('products:adjust', id, delta, note),
  recordSale: (id: number, quantity: number, unitPrice: number) =>
    ipcRenderer.invoke('products:sell', id, quantity, unitPrice),
  listOrders: () => ipcRenderer.invoke('orders:list'),
  createOrder: (input: OrderInput) => ipcRenderer.invoke('orders:create', input),
  updateOrder: (id: number, input: OrderInput) => ipcRenderer.invoke('orders:update', id, input),
  updateOrderStatus: (id: number, status: OrderStatus) => ipcRenderer.invoke('orders:status', id, status),
  receiveOrder: (id: number) => ipcRenderer.invoke('orders:receive', id),
  refreshOrder: (id: number) => ipcRenderer.invoke('orders:refresh', id),
  refreshAllOrders: () => ipcRenderer.invoke('orders:refreshAll'),
  openOrderUrl: (url: string) => ipcRenderer.invoke('orders:openUrl', url),
  trackingUrl: (tracking: string, carrier: string) =>
    ipcRenderer.invoke('orders:trackingUrl', tracking, carrier),
  listDeals: () => ipcRenderer.invoke('deals:list'),
  openDeal: (input: DealInput) => ipcRenderer.invoke('deals:open', input),
  closeDeal: (id: number, actualReturn: number, accountId?: number | null) =>
    ipcRenderer.invoke('deals:close', id, actualReturn, accountId),
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  upsertAccount: (input: CapitalAccountInput, id?: number) =>
    ipcRenderer.invoke('accounts:upsert', input, id),
  deleteAccount: (id: number) => ipcRenderer.invoke('accounts:delete', id),
  adjustAccount: (id: number, delta: number, note: string) =>
    ipcRenderer.invoke('accounts:adjust', id, delta, note),
  listCapitalEvents: () => ipcRenderer.invoke('capital:list'),
  getDbPath: () => ipcRenderer.invoke('app:dbPath'),
  onBooksUpdated: (callback: () => void) => {
    const listener = (): void => callback()
    ipcRenderer.on('books:updated', listener)
    return () => ipcRenderer.removeListener('books:updated', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type TerminalApi = typeof api
