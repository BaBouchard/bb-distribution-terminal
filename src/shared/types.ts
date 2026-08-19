export type PageId = 'dashboard' | 'inventory' | 'shipments' | 'capital' | 'deals' | 'settings'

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

export interface ShipmentItem {
  id: number
  shipmentId: number
  productId: number | null
  sku: string
  productName: string
  quantity: number
  unitCost: number
}

export interface ShipmentItemInput {
  sku: string
  productName: string
  quantity: number
  unitCost: number
  productId?: number | null
}

export type ShipmentStatus = 'ordered' | 'in_transit' | 'arrived' | 'received' | 'cancelled'

export interface Shipment {
  id: number
  reference: string
  supplier: string
  status: ShipmentStatus
  eta: string | null
  freightCost: number
  fundedDealId: number | null
  notes: string
  createdAt: string
  receivedAt: string | null
  items: ShipmentItem[]
  merchandiseValue: number
}

export interface ShipmentInput {
  reference: string
  supplier: string
  eta: string
  freightCost: number
  fundedDealId: number | null
  notes: string
  items: ShipmentItemInput[]
}

export interface Deal {
  id: number
  name: string
  counterparty: string
  capitalAllocated: number
  expectedReturn: number | null
  actualReturn: number | null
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
  notes: string
}

export interface CapitalEvent {
  id: number
  kind: string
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
  inventoryByCategory: { category: string; value: number; units: number }[]
  inboundByStatus: { status: string; count: number }[]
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
