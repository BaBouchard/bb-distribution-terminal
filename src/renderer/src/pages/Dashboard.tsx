import type { JSX } from 'react'
import { money, number, whenTime } from '../lib/format'
import { ShipmentMap } from '../components/ShipmentMap'
import type { DashboardData } from '@shared/types'

function profitClass(data: DashboardData): string {
  if (data.inventoryResellValue <= 0) return ''
  if (data.inventoryExpectedProfit > 0) return 'profit'
  if (data.inventoryExpectedProfit < 0) return 'loss'
  return ''
}

function profitLabel(data: DashboardData, currency: string): string {
  if (data.inventoryUnits > 0 && data.inventoryResellValue <= 0) return '—'
  return money(data.inventoryExpectedProfit, currency)
}

function profitHint(data: DashboardData, currency: string): string {
  if (data.inventoryUnits === 0) return 'Add inventory and an estimated resell per SKU'
  if (data.inventoryResellValue <= 0) return 'Set an estimated resell on each SKU'
  const base = `Resell ${money(data.inventoryResellValue, currency)} minus cost`
  if (!data.inventoryUnpricedUnits) return base
  return `${base} · ${number(data.inventoryUnpricedUnits)} unit${data.inventoryUnpricedUnits === 1 ? '' : 's'} unpriced`
}

export function Dashboard({
  data,
  currency,
  darkMode = false,
  onRefreshTracking
}: {
  data: DashboardData
  currency: string
  darkMode?: boolean
  onRefreshTracking: () => Promise<void>
}): JSX.Element {
  return (
    <>
      <div className="metrics">
        <article className="card metric">
          <div className="label">Available capital</div>
          <div className="value">{money(data.availableCapital, currency)}</div>
          <div className="hint">
            {data.capitalByAccount.length
              ? data.capitalByAccount.map((row) => row.name).join(' + ')
              : 'Add sources on the Capital page'}
          </div>
        </article>
        <article className="card metric">
          <div className="label">Working capital</div>
          <div className="value">{money(data.workingCapital, currency)}</div>
          <div className="hint">
            Inventory {money(data.inventoryValue, currency)} + shipping {money(data.inboundValue, currency)}
          </div>
        </article>
        <article className="card metric">
          <div className="label">Open orders</div>
          <div className="value">{number(data.inboundCount)}</div>
          <div className="hint">
            {number(data.inboundUnits)} units · {money(data.inboundValue, currency)} inbound
          </div>
        </article>
        <article className="card metric">
          <div className="label">Inventory at cost</div>
          <div className="value">{money(data.inventoryValue, currency)}</div>
          <div className="hint">
            {data.inventorySkus} SKU{data.inventorySkus === 1 ? '' : 's'}
            {data.lowStockCount ? ` · ${data.lowStockCount} low` : ''}
          </div>
        </article>
        <article className="card metric">
          <div className="label">Total units</div>
          <div className="value">{number(data.inventoryUnits)}</div>
          <div className="hint">On hand in inventory</div>
        </article>
        <article className="card metric">
          <div className="label">Expected profit</div>
          <div className={`value ${profitClass(data)}`}>{profitLabel(data, currency)}</div>
          <div className="hint">{profitHint(data, currency)}</div>
        </article>
      </div>

      <div className="grid-2 map-grid">
        <article className="card map-panel">
          <div className="section-title">
            <h3>Live shipment map</h3>
            <button className="btn small ghost" onClick={() => void onRefreshTracking()}>
              Refresh tracking
            </button>
          </div>
          <ShipmentMap pins={data.shipmentPins} darkMode={darkMode} />
        </article>
        <article className="card">
          <div className="section-title">
            <h3>Recent activity</h3>
          </div>
          <ul className="activity">
            {data.recentActivity.map((item) => (
              <li key={item.id}>
                <div>
                  <div className="kind">{item.kind}</div>
                  <div className="time">{whenTime(item.createdAt)}</div>
                </div>
                <div>{item.message}</div>
              </li>
            ))}
          </ul>
        </article>
      </div>
    </>
  )
}
