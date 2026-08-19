export type PageId = 'dashboard' | 'inventory' | 'orders' | 'capital' | 'deals' | 'settings'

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
  unitCost: number
  unitPrice: number
  quantity: number
  location: string
  reorderPoint: number
  notes: string
  createdAt: string
  updatedAt: string
}

export interface ProductInput {
  sku: string
  name: string
  category: string
  unitCost: number
  unitPrice: number
  quantity: number
  location: string
  reorderPoint: number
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

export interface ShipmentPin {
  id: number
  reference: string
  supplier: string
  status: OrderStatus
  trackingNumber: string
  confirmationUrl: string
  locationLabel: string
  lat: number | null
  lng: number | null
  lastCheckedAt: string | null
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
  workingCapital: number
  totalCapital: number
  inventoryUnits: number
  inventoryValue: number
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
