import type { JSX } from 'react'
import { money, number, whenTime } from '../lib/format'
import { ShipmentMap } from '../components/ShipmentMap'
import type { DashboardData } from '@shared/types'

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
          <div className="hint">Tied up in {data.openDeals} open deal{data.openDeals === 1 ? '' : 's'}</div>
        </article>
        <article className="card metric">
          <div className="label">Open orders</div>
          <div className="value">{number(data.inboundCount)}</div>
          <div className="hint">
            {number(data.inboundUnits)} units · {money(data.inboundValue, currency)} inbound
          </div>
        </article>
        <article className="card metric">
          <div className="label">Inventory</div>
          <div className="value">{money(data.inventoryValue, currency)}</div>
          <div className="hint">
            {number(data.inventoryUnits)} units · {data.inventorySkus} SKUs
            {data.lowStockCount ? ` · ${data.lowStockCount} low` : ''}
          </div>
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
