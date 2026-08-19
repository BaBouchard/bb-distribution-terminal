import type { JSX } from 'react'
import { money, number, whenTime } from '../lib/format'
import type { DashboardData } from '@shared/types'

export function Dashboard({ data, currency }: { data: DashboardData; currency: string }): JSX.Element {
  const maxCategory = Math.max(1, ...data.inventoryByCategory.map((row) => row.value))

  return (
    <>
      <div className="metrics">
        <article className="card metric">
          <div className="label">Available capital</div>
          <div className="value">{money(data.availableCapital, currency)}</div>
          <div className="hint">Cash free to deploy</div>
        </article>
        <article className="card metric">
          <div className="label">Working capital</div>
          <div className="value">{money(data.workingCapital, currency)}</div>
          <div className="hint">Tied up in {data.openDeals} open deal{data.openDeals === 1 ? '' : 's'}</div>
        </article>
        <article className="card metric">
          <div className="label">Inbound shipments</div>
          <div className="value">{number(data.inboundCount)}</div>
          <div className="hint">
            {number(data.inboundUnits)} units · {money(data.inboundValue, currency)} in transit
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

      <div className="grid-2">
        <article className="card">
          <div className="section-title">
            <h3>Inventory by category</h3>
            <span className="badge">At cost</span>
          </div>
          <div className="bars">
            {data.inventoryByCategory.map((row) => (
              <div className="bar-row" key={row.category}>
                <span>{row.category || 'Uncategorized'}</span>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${(row.value / maxCategory) * 100}%` }} />
                </div>
                <span className="num">{money(row.value, currency)}</span>
              </div>
            ))}
          </div>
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
