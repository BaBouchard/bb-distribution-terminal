import { contextBridge, ipcRenderer } from 'electron'
import type { TerminalApi } from '../shared/terminal-api'
import type { ApiResult } from '../shared/types'

function rpc<T = void>(method: string, args: unknown[] = []): Promise<ApiResult<T>> {
  return ipcRenderer.invoke('rpc', method, args)
}

const api: TerminalApi = {
  getDashboard: () => rpc('dashboard:get'),
  getSettings: () => rpc('settings:get'),
  saveSettings: (settings) => rpc('settings:save', [settings]),
  listProducts: () => rpc('products:list'),
  upsertProduct: (input, id) => rpc('products:upsert', [input, id]),
  deleteProduct: (id) => rpc('products:delete', [id]),
  listInventoryUnits: (productId) => rpc('products:units', [productId]),
  addInventoryUnits: (input) => rpc('products:addUnits', [input]),
  updateInventoryUnit: (id, unitCost, notes) => rpc('products:updateUnit', [id, unitCost, notes]),
  deleteInventoryUnit: (id) => rpc('products:deleteUnit', [id]),
  adjustStock: (id, delta, note) => rpc('products:adjust', [id, delta, note]),
  recordSale: (id, quantity, unitPrice) => rpc('products:sell', [id, quantity, unitPrice]),
  listOrders: () => rpc('orders:list'),
  createOrder: (input) => rpc('orders:create', [input]),
  updateOrder: (id, input) => rpc('orders:update', [id, input]),
  updateOrderStatus: (id, status) => rpc('orders:status', [id, status]),
  receiveOrder: (id) => rpc('orders:receive', [id]),
  refreshOrder: (id) => rpc('orders:refresh', [id]),
  refreshAllOrders: () => rpc('orders:refreshAll'),
  scrapeOrderConfirmation: (url, discountPercent) =>
    rpc('orders:scrapeConfirmation', [url, discountPercent]),
  getOrderTrackingDetail: (id) => rpc('orders:trackingDetail', [id]),
  openOrderUrl: (url) => rpc('orders:openUrl', [url]),
  trackingUrl: (tracking, carrier) => rpc('orders:trackingUrl', [tracking, carrier]),
  detectCarrier: (tracking) => rpc('orders:detectCarrier', [tracking]),
  listDeals: () => rpc('deals:list'),
  openDeal: (input) => rpc('deals:open', [input]),
  closeDeal: (id, actualReturn, accountId) => rpc('deals:close', [id, actualReturn, accountId]),
  listAccounts: () => rpc('accounts:list'),
  upsertAccount: (input, id) => rpc('accounts:upsert', [input, id]),
  deleteAccount: (id) => rpc('accounts:delete', [id]),
  adjustAccount: (id, delta, note) => rpc('accounts:adjust', [id, delta, note]),
  listCapitalEvents: () => rpc('capital:list'),
  listGiftCards: (accountId) => rpc('giftCards:list', [accountId]),
  giftCardRates: () => rpc('giftCards:rates'),
  upsertGiftCard: (input, id) => rpc('giftCards:upsert', [input, id]),
  deleteGiftCard: (id) => rpc('giftCards:delete', [id]),
  listGiftCardOrderGroups: () => rpc('giftCardGroups:list'),
  createGiftCardOrderGroup: (name, notes) => rpc('giftCardGroups:create', [name, notes]),
  deleteGiftCardOrderGroup: (id) => rpc('giftCardGroups:delete', [id]),
  addGiftCardToOrderGroup: (cardId, groupId) => rpc('giftCardGroups:addCard', [cardId, groupId]),
  removeGiftCardFromOrderGroup: (cardId) => rpc('giftCardGroups:removeCard', [cardId]),
  createGiftCardOrderGroupAndAdd: (cardId, name) => rpc('giftCardGroups:createAndAdd', [cardId, name]),
  getDbPath: () => rpc('app:dbPath'),
  refreshSourcing: () => rpc('sourcing:refresh'),
  onBooksUpdated: (callback) => {
    const listener = (): void => callback()
    ipcRenderer.on('books:updated', listener)
    return () => ipcRenderer.removeListener('books:updated', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type { TerminalApi }
