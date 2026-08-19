import { contextBridge, ipcRenderer } from 'electron'
import type { DealInput, ProductInput, Settings, ShipmentInput, ShipmentStatus } from '../shared/types'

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
  listShipments: () => ipcRenderer.invoke('shipments:list'),
  createShipment: (input: ShipmentInput) => ipcRenderer.invoke('shipments:create', input),
  updateShipmentStatus: (id: number, status: ShipmentStatus) =>
    ipcRenderer.invoke('shipments:status', id, status),
  receiveShipment: (id: number) => ipcRenderer.invoke('shipments:receive', id),
  listDeals: () => ipcRenderer.invoke('deals:list'),
  openDeal: (input: DealInput) => ipcRenderer.invoke('deals:open', input),
  closeDeal: (id: number, actualReturn: number) => ipcRenderer.invoke('deals:close', id, actualReturn),
  listCapitalEvents: () => ipcRenderer.invoke('capital:list'),
  deposit: (amount: number, note: string) => ipcRenderer.invoke('capital:deposit', amount, note),
  withdraw: (amount: number, note: string) => ipcRenderer.invoke('capital:withdraw', amount, note),
  getDbPath: () => ipcRenderer.invoke('app:dbPath')
}

contextBridge.exposeInMainWorld('api', api)

export type TerminalApi = typeof api
