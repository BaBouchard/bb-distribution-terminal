import type {
  ApiResult,
  CapitalAccount,
  CapitalAccountInput,
  CapitalEvent,
  DashboardData,
  Deal,
  DealInput,
  GiftCard,
  GiftCardInput,
  Order,
  OrderInput,
  OrderStatus,
  OrderTrackingDetail,
  Product,
  ProductInput,
  ScrapedOrderDraft,
  Settings,
  TrackingUpdate
} from './types'

export interface TerminalApi {
  getDashboard: () => Promise<ApiResult<DashboardData>>
  getSettings: () => Promise<ApiResult<Settings>>
  saveSettings: (settings: Settings) => Promise<ApiResult>
  listProducts: () => Promise<ApiResult<Product[]>>
  upsertProduct: (input: ProductInput, id?: number) => Promise<ApiResult>
  deleteProduct: (id: number) => Promise<ApiResult>
  adjustStock: (id: number, delta: number, note: string) => Promise<ApiResult>
  recordSale: (id: number, quantity: number, unitPrice: number) => Promise<ApiResult>
  listOrders: () => Promise<ApiResult<Order[]>>
  createOrder: (input: OrderInput) => Promise<ApiResult>
  updateOrder: (id: number, input: OrderInput) => Promise<ApiResult>
  updateOrderStatus: (id: number, status: OrderStatus) => Promise<ApiResult>
  receiveOrder: (id: number) => Promise<ApiResult>
  refreshOrder: (id: number) => Promise<ApiResult<TrackingUpdate>>
  refreshAllOrders: () => Promise<ApiResult>
  scrapeOrderConfirmation: (
    url: string,
    discountPercent: number
  ) => Promise<ApiResult<ScrapedOrderDraft>>
  getOrderTrackingDetail: (id: number) => Promise<ApiResult<OrderTrackingDetail>>
  openOrderUrl: (url: string) => Promise<ApiResult>
  trackingUrl: (tracking: string, carrier: string) => Promise<ApiResult<string>>
  detectCarrier: (tracking: string) => Promise<ApiResult<string>>
  listDeals: () => Promise<ApiResult<Deal[]>>
  openDeal: (input: DealInput) => Promise<ApiResult>
  closeDeal: (id: number, actualReturn: number, accountId?: number | null) => Promise<ApiResult>
  listAccounts: () => Promise<ApiResult<CapitalAccount[]>>
  upsertAccount: (input: CapitalAccountInput, id?: number) => Promise<ApiResult>
  deleteAccount: (id: number) => Promise<ApiResult>
  adjustAccount: (id: number, delta: number, note: string) => Promise<ApiResult>
  listCapitalEvents: () => Promise<ApiResult<CapitalEvent[]>>
  listGiftCards: (accountId?: number) => Promise<ApiResult<GiftCard[]>>
  upsertGiftCard: (input: GiftCardInput, id?: number) => Promise<ApiResult>
  deleteGiftCard: (id: number) => Promise<ApiResult>
  getDbPath: () => Promise<ApiResult<string>>
  onBooksUpdated: (callback: () => void) => () => void
}
