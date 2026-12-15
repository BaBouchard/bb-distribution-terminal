export type PageId =
  | 'dashboard'
  | 'inventory'
  | 'inventory_sku'
  | 'orders'
  | 'capital'
  | 'gift_cards'
  | 'deals'
  | 'sourcing'
  | 'settings'

export type GiftCardStatus = 'active' | 'spent' | 'expired'

export interface GiftCard {
  id: number
  accountId: number
  retailer: string
  code: string
  pin: string
  balance: number
  faceValue: number | null
  discountPercent: number
  orderGroupId: number | null
  purchasedAt: string | null
  expiresAt: string | null
  status: GiftCardStatus
  notes: string
  createdAt: string
  updatedAt: string
}

export interface GiftCardInput {
  accountId: number
  retailer: string
  code: string
  pin: string
  balance: number
  faceValue: number | null
  discountPercent: number
  purchasedAt: string | null
  expiresAt: string | null
  status: GiftCardStatus
  notes: string
}

export type GiftCardOrderGroupStatus = 'open' | 'closed'

export interface GiftCardOrderGroup {
  id: number
  name: string
  status: GiftCardOrderGroupStatus
  notes: string
  createdAt: string
  updatedAt: string
  cardCount: number
  faceTotal: number
  discountPercent: number
  cards: GiftCard[]
}

export interface GiftCardMarketRate {
  retailer: string
  retailerImage: string
  discount: number | null
  seller: string
  offerUrl: string
  logoUrl: string
}

export type CapitalKind = 'cash' | 'gift_card' | 'line_of_credit' | 'credit_card' | 'other'

export interface CapitalAccount {
  id: number
  name: string
  kind: CapitalKind
  available: number
  creditLimit: number | null
  notes: string
  createdAt: string
  updatedAt: string
}

export interface CapitalAccountInput {
  name: string
  kind: CapitalKind
  available: number
  creditLimit: number | null
  notes: string
}

export interface Product {
  id: number
  sku: string
  name: string
  category: string
  /** Average on-hand unit cost (derived from inventory units). */
  unitCost: number
  /** Estimated resell value for one unit of this SKU. */
  unitPrice: number
  quantity: number
  /** Sum of on-hand unit costs. */
  totalCost: number
  /** quantity × estimated resell. */
  totalPrice: number
  location: string
  reorderPoint: number
  notes: string
  createdAt: string
  updatedAt: string
}

/** SKU shell — inventory units are added separately on the SKU page. */
export interface ProductInput {
  sku: string
  name: string
  category: string
  /** Estimated resell value for one unit of this SKU. */
  unitPrice: number
  location: string
  reorderPoint: number
  notes: string
}

export interface InventoryUnit {
  id: number
  productId: number
  unitCost: number
  notes: string
  sourceOrderId: number | null
  createdAt: string
}

export interface InventoryUnitInput {
  productId: number
  quantity: number
  unitCost: number
  notes: string
}

export interface OrderItem {
  id: number
  orderId: number
  productId: number | null
  sku: string
  productName: string
  quantity: number
  unitCost: number
}

export interface OrderItemInput {
  sku: string
  productName: string
  quantity: number
  unitCost: number
  productId?: number | null
}

export type OrderStatus = 'processing' | 'shipped' | 'delivered' | 'received' | 'cancelled'

export interface Order {
  id: number
  reference: string
  supplier: string
  vendorOrderNumber: string
  status: OrderStatus
  orderedAt: string | null
  eta: string | null
  freightCost: number
  fundedDealId: number | null
  fundedAccountId: number | null
  trackingNumber: string
  carrier: string
  confirmationUrl: string
  lastLocation: string
  lastLat: number | null
  lastLng: number | null
  lastCheckedAt: string | null
  notes: string
  createdAt: string
  receivedAt: string | null
  items: OrderItem[]
  merchandiseValue: number
}

export interface OrderInput {
  reference: string
  supplier: string
  vendorOrderNumber: string
  orderedAt: string
  eta: string
  freightCost: number
  fundedDealId: number | null
  fundedAccountId: number | null
  trackingNumber: string
  confirmationUrl: string
  notes: string
  items: OrderItemInput[]
}

export interface ScrapedOrderItem {
  sku: string
  productName: string
  quantity: number
  listUnitCost: number
  unitCost: number
}

export interface ScrapedOrderDraft {
  reference: string
  supplier: string
  vendorOrderNumber: string
  orderedAt: string
  eta: string
  freightCost: number
  listFreightCost: number
  trackingNumber: string
  confirmationUrl: string
  notes: string
  discountPercent: number
  listMerchandiseTotal: number
  merchandiseTotal: number
  listGrandTotal: number
  grandTotal: number
  items: ScrapedOrderItem[]
  warnings: string[]
}

export interface ShipmentPin {
  id: number
  reference: string
  supplier: string
  status: OrderStatus
  trackingNumber: string
  carrier: string
  confirmationUrl: string
  locationLabel: string
  lat: number | null
  lng: number | null
  lastCheckedAt: string | null
}

export interface TrackingHistoryEvent {
  time: string
  location: string
  description: string
  provider?: string
}

export interface ShipmentTrackingDetail {
  trackingNumber: string
  carrier: string
  serviceType: string
  status: string
  subStatus: string
  locationLabel: string
  estimatedDelivery: string
  shipperLocation: string
  recipientLocation: string
  daysInTransit: number | null
  trackingUrl: string
  events: TrackingHistoryEvent[]
  milestones: { stage: string; time: string | null }[]
  providers: { name: string; phone: string; website: string; serviceType: string; lastSync: string }[]
  message: string
}

export interface OrderTrackingDetail {
  orderId: number
  reference: string
  supplier: string
  vendorOrderNumber: string
  status: OrderStatus
  orderedAt: string | null
  eta: string | null
  freightCost: number
  confirmationUrl: string
  lastLocation: string
  lastCheckedAt: string | null
  tracking: ShipmentTrackingDetail | null
}

export interface Deal {
  id: number
  name: string
  counterparty: string
  capitalAllocated: number
  expectedReturn: number | null
  actualReturn: number | null
  fundedAccountId: number | null
  status: 'open' | 'closed'
  notes: string
  openedAt: string
  closedAt: string | null
}

export interface DealInput {
  name: string
  counterparty: string
  capitalAllocated: number
  expectedReturn: number | null
  fundedAccountId: number | null
  notes: string
}

export interface CapitalEvent {
  id: number
  kind: string
  accountId: number | null
  availableDelta: number
  workingDelta: number
  note: string
  createdAt: string
}

export interface ActivityItem {
  id: number
  kind: string
  message: string
  createdAt: string
}

export interface DashboardData {
  availableCapital: number
  /** Inventory at cost plus the cost of orders still shipping. */
  workingCapital: number
  totalCapital: number
  inventoryUnits: number
  /** On-hand inventory at cost. */
  inventoryValue: number
  /** Sum of estimated resell × quantity, for SKUs that have a resell set. */
  inventoryResellValue: number
  /** Estimated resell minus cost, for SKUs that have a resell set. */
  inventoryExpectedProfit: number
  /** On-hand units whose SKU has no estimated resell yet. */
  inventoryUnpricedUnits: number
  inventorySkus: number
  inboundCount: number
  inboundUnits: number
  inboundValue: number
  openDeals: number
  lowStockCount: number
  recentActivity: ActivityItem[]
  capitalByAccount: { id: number; name: string; kind: string; available: number }[]
  shipmentPins: ShipmentPin[]
}

export interface Settings {
  companyName: string
  currency: string
  trackingApiKey: string
  darkMode: boolean
}

export interface SourcingLink {
  store: string
  price: number
  url: string
  source: 'client' | 'found'
}

export interface SourcingDeal {
  id: string
  title: string
  image: string
  retail: number
  clientPays: number
  links: SourcingLink[]
}

export interface SourcingCatalog {
  name: string
  checkedOn: string
  reviewed: number
  deals: SourcingDeal[]
}

export interface ApiResult<T = void> {
  ok: boolean
  error?: string
  data?: T
}

export interface TrackingUpdate {
  status?: OrderStatus
  carrier?: string
  locationLabel?: string
  lat?: number | null
  lng?: number | null
  detail?: string
}
