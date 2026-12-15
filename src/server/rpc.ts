import type { ApiResult } from '../shared/types'
import {
  addGiftCardToOrderGroup,
  addInventoryUnits,
  adjustAccount,
  adjustStock,
  closeDeal,
  createGiftCardOrderGroup,
  createGiftCardOrderGroupAndAdd,
  createOrder,
  deleteAccount,
  deleteGiftCard,
  deleteGiftCardOrderGroup,
  deleteInventoryUnit,
  deleteProduct,
  getDashboard,
  getDbPath,
  getSettings,
  listAccounts,
  listCapitalEvents,
  listDeals,
  listGiftCardOrderGroups,
  listGiftCards,
  listInventoryUnits,
  listOrders,
  listProducts,
  openDeal,
  receiveOrder,
  recordSale,
  removeGiftCardFromOrderGroup,
  saveSettings,
  updateInventoryUnit,
  updateOrder,
  updateOrderStatus,
  upsertAccount,
  upsertGiftCard,
  upsertProduct
} from './database'
import { refreshSingleOrder, trackingPageUrl } from './tracking-node'
import { detectCarrier } from '../shared/carrier'
import type {
  CapitalAccountInput,
  DealInput,
  GiftCardInput,
  InventoryUnitInput,
  Order,
  OrderInput,
  OrderStatus,
  ProductInput,
  Settings,
  TrackingUpdate
} from '../shared/types'

export function wrap<T>(fn: () => T): ApiResult<T> {
  try {
    return { ok: true, data: fn() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unexpected error' }
  }
}

export async function wrapAsync<T>(fn: () => Promise<T>): Promise<ApiResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unexpected error' }
  }
}

export async function handleRpc(
  method: string,
  args: unknown[],
  hooks?: {
    onMutate?: () => void
    openExternal?: (url: string) => void
    refreshOrderTracking?: (order: Order) => Promise<TrackingUpdate>
  }
): Promise<ApiResult<unknown>> {
  const touch = (): void => {
    hooks?.onMutate?.()
  }

  async function autoRefreshOrder(id: number, input: OrderInput): Promise<void> {
    if (!input.trackingNumber.trim() && !input.confirmationUrl.trim()) return
    try {
      await refreshSingleOrder(id, hooks?.refreshOrderTracking)
    } catch {
      // Tracking lookup can fail without blocking save.
    }
  }

  switch (method) {
    case 'dashboard:get':
      return wrap(() => getDashboard())
    case 'settings:get':
      return wrap(() => getSettings())
    case 'settings:save':
      return wrap(() => {
        saveSettings(args[0] as Settings)
        touch()
      })
    case 'products:list':
      return wrap(() => listProducts())
    case 'products:upsert':
      return wrap(() => {
        upsertProduct(args[0] as ProductInput, args[1] as number | undefined)
        touch()
      })
    case 'products:delete':
      return wrap(() => {
        deleteProduct(args[0] as number)
        touch()
      })
    case 'products:units':
      return wrap(() => listInventoryUnits(args[0] as number))
    case 'products:addUnits':
      return wrap(() => {
        addInventoryUnits(args[0] as InventoryUnitInput)
        touch()
      })
    case 'products:updateUnit':
      return wrap(() => {
        updateInventoryUnit(args[0] as number, args[1] as number, args[2] as string)
        touch()
      })
    case 'products:deleteUnit':
      return wrap(() => {
        deleteInventoryUnit(args[0] as number)
        touch()
      })
    case 'products:adjust':
      return wrap(() => {
        adjustStock(args[0] as number, args[1] as number, args[2] as string)
        touch()
      })
    case 'products:sell':
      return wrap(() => {
        recordSale(args[0] as number, args[1] as number, args[2] as number)
        touch()
      })
    case 'orders:list':
      return wrap(() => listOrders())
    case 'orders:create':
      return wrapAsync(async () => {
        const input = args[0] as OrderInput
        const id = createOrder(input)
        await autoRefreshOrder(id, input)
        touch()
      })
    case 'orders:update':
      return wrapAsync(async () => {
        const id = args[0] as number
        const input = args[1] as OrderInput
        updateOrder(id, input)
        await autoRefreshOrder(id, input)
        touch()
      })
    case 'orders:status':
      return wrap(() => {
        updateOrderStatus(args[0] as number, args[1] as OrderStatus)
        touch()
      })
    case 'orders:receive':
      return wrap(() => {
        receiveOrder(args[0] as number)
        touch()
      })
    case 'orders:refresh':
      return wrapAsync(async () => {
        const order = listOrders().find((item) => item.id === (args[0] as number))
        if (!order) throw new Error('Order not found')
        await refreshSingleOrder(order.id, hooks?.refreshOrderTracking)
        touch()
        const refreshed = listOrders().find((item) => item.id === order.id)
        return {
          status: refreshed?.status,
          carrier: refreshed?.carrier,
          locationLabel: refreshed?.lastLocation,
          lat: refreshed?.lastLat,
          lng: refreshed?.lastLng
        } satisfies TrackingUpdate
      })
    case 'orders:refreshAll':
      return wrapAsync(async () => {
        const { refreshAllTrackableOrders } = await import('./tracking-node')
        await refreshAllTrackableOrders(hooks?.refreshOrderTracking)
        touch()
      })
    case 'orders:scrapeConfirmation':
      return wrapAsync(async () => {
        const { scrapeOrderConfirmation } = await import('./order-scrape')
        const url = String(args[0] || '')
        const discountPercent = Number(args[1] ?? 0)
        return scrapeOrderConfirmation(url, discountPercent)
      })
    case 'orders:trackingDetail':
      return wrapAsync(async () => {
        const { getOrderTrackingDetail } = await import('./tracking-api')
        return getOrderTrackingDetail(args[0] as number)
      })
    case 'orders:openUrl':
      return wrap(() => {
        const parsed = new URL(args[0] as string)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('Only http(s) confirmation pages can be opened')
        }
        if (hooks?.openExternal) {
          void hooks.openExternal(parsed.toString())
        }
      })
    case 'orders:trackingUrl':
      return wrap(() => trackingPageUrl(args[0] as string, args[1] as string))
    case 'orders:detectCarrier':
      return wrap(() => detectCarrier(args[0] as string))
    case 'deals:list':
      return wrap(() => listDeals())
    case 'deals:open':
      return wrap(() => {
        openDeal(args[0] as DealInput)
        touch()
      })
    case 'deals:close':
      return wrap(() => {
        closeDeal(args[0] as number, args[1] as number, args[2] as number | null | undefined)
        touch()
      })
    case 'accounts:list':
      return wrap(() => listAccounts())
    case 'accounts:upsert':
      return wrap(() => {
        upsertAccount(args[0] as CapitalAccountInput, args[1] as number | undefined)
        touch()
      })
    case 'accounts:delete':
      return wrap(() => {
        deleteAccount(args[0] as number)
        touch()
      })
    case 'accounts:adjust':
      return wrap(() => {
        adjustAccount(args[0] as number, args[1] as number, args[2] as string)
        touch()
      })
    case 'capital:list':
      return wrap(() => listCapitalEvents())
    case 'giftCards:list':
      return wrap(() => listGiftCards(args[0] as number | undefined))
    case 'giftCards:rates':
      return wrapAsync(async () => {
        const { giftCardMarketRates } = await import('./cardbear')
        return giftCardMarketRates()
      })
    case 'giftCards:upsert':
      return wrap(() => {
        upsertGiftCard(args[0] as GiftCardInput, args[1] as number | undefined)
        touch()
      })
    case 'giftCards:delete':
      return wrap(() => {
        deleteGiftCard(args[0] as number)
        touch()
      })
    case 'giftCardGroups:list':
      return wrap(() => listGiftCardOrderGroups())
    case 'giftCardGroups:create':
      return wrap(() => {
        const id = createGiftCardOrderGroup(String(args[0] || ''), String(args[1] || ''))
        touch()
        return id
      })
    case 'giftCardGroups:delete':
      return wrap(() => {
        deleteGiftCardOrderGroup(args[0] as number)
        touch()
      })
    case 'giftCardGroups:addCard':
      return wrap(() => {
        addGiftCardToOrderGroup(args[0] as number, args[1] as number)
        touch()
      })
    case 'giftCardGroups:removeCard':
      return wrap(() => {
        removeGiftCardFromOrderGroup(args[0] as number)
        touch()
      })
    case 'giftCardGroups:createAndAdd':
      return wrap(() => {
        const id = createGiftCardOrderGroupAndAdd(args[0] as number, String(args[1] || ''))
        touch()
        return id
      })
    case 'app:dbPath':
      return wrap(() => getDbPath())
    case 'sourcing:refresh':
      return wrapAsync(async () => {
        const { refreshSourcingCatalog } = await import('./sourcing-refresh')
        return refreshSourcingCatalog()
      })
    default:
      return { ok: false, error: `Unknown method: ${method}` }
  }
}
