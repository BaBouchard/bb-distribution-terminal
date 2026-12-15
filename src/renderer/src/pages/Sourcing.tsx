import { useMemo, useState, type JSX } from 'react'
import amazonLogo from '../assets/retailers/amazon.svg'
import pcrichardLogo from '../assets/retailers/pcrichard.svg'
import rokuLogo from '../assets/retailers/roku.svg'
import walmartLogo from '../assets/retailers/walmart.svg'
import { sourcingClient, type SourcingDeal } from '../data/sourcing'
import { money } from '../lib/format'
import type { SourcingCatalog } from '@shared/types'

const RETAILER_LOGOS: { match: (store: string) => boolean; src: string }[] = [
  { match: (store) => store.startsWith('walmart'), src: walmartLogo },
  { match: (store) => store.startsWith('amazon'), src: amazonLogo },
  { match: (store) => store.startsWith('roku'), src: rokuLogo },
  { match: (store) => store.includes('richard'), src: pcrichardLogo }
]

function retailerLogo(store: string): string | null {
  const name = store.toLowerCase()
  return RETAILER_LOGOS.find((logo) => logo.match(name))?.src ?? null
}

function bestPrice(deal: SourcingDeal): number {
  return Math.min(...deal.links.map((link) => link.price))
}

function spread(deal: SourcingDeal): number {
  return deal.clientPays - bestPrice(deal)
}

export function Sourcing({ currency }: { currency: string }): JSX.Element {
  const [query, setQuery] = useState('')
  const [catalog, setCatalog] = useState<SourcingCatalog>(sourcingClient)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState('')
  const deals = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return [...catalog.deals]
      .filter((deal) => {
        if (!needle) return true
        const haystack = [deal.title, ...deal.links.map((link) => link.store)].join(' ').toLowerCase()
        return haystack.includes(needle)
      })
      .sort((a, b) => spread(b) - spread(a))
  }, [catalog, query])

  const bestSpread = catalog.deals.reduce((max, deal) => Math.max(max, spread(deal)), 0)

  async function refreshDeals(): Promise<void> {
    setRefreshing(true)
    setRefreshError('')
    const result = await window.api.refreshSourcing()
    setRefreshing(false)
    if (!result.ok || !result.data) {
      setRefreshError(result.error || 'Could not refresh deals')
      return
    }
    setCatalog(result.data)
  }

  return (
    <div>
      <div className="metrics">
        <article className="card metric">
          <div className="label">Client</div>
          <div className="value" style={{ fontSize: 22 }}>
            {catalog.name}
          </div>
          <div className="hint">Buys these at a set price</div>
        </article>
        <article className="card metric">
          <div className="label">Deals still cheap</div>
          <div className="value">{catalog.deals.length}</div>
          <div className="hint">{catalog.reviewed} active deals checked</div>
        </article>
        <article className="card metric">
          <div className="label">Best spread</div>
          <div className="value profit">{money(bestSpread, currency)}</div>
          <div className="hint">Client price minus the cheapest store</div>
        </article>
      </div>

      <p className="hint">
        Prices checked {catalog.checkedOn}. A Points4Days deal is listed only when a linked store is still
        selling it for less than {catalog.name} pays. Their store links are kept, along with any other store found
        below that price.
      </p>

      <div className="toolbar">
        <input
          className="search"
          value={query}
          placeholder="Search item or store"
          onChange={(event) => setQuery(event.target.value)}
        />
        <button className="btn" type="button" disabled={refreshing} onClick={() => void refreshDeals()}>
          {refreshing ? 'Refreshing' : 'Refresh deals'}
        </button>
      </div>
      {refreshError ? <p className="hint">{refreshError}</p> : null}

      <div className="sourcing-grid">
        {deals.length === 0 ? <div className="card empty">No sourcing deals match that search.</div> : null}
        {deals.map((deal) => {
          const low = bestPrice(deal)
          const gain = spread(deal)
          return (
            <article className="card sourcing-card" key={deal.id}>
              <div className="sourcing-photo-wrap">
                <img className="sourcing-photo" src={deal.image} alt="" />
                <span className="badge ok sourcing-spread">+{money(gain, currency)}</span>
              </div>
              <h3 className="sourcing-title">{deal.title}</h3>
              <div className="sourcing-stats">
                <div className="sourcing-stat">
                  <span className="label">Retail</span>
                  <span className="num">{money(deal.retail, currency)}</span>
                </div>
                <div className="sourcing-stat">
                  <span className="label">Pays</span>
                  <span className="num">{money(deal.clientPays, currency)}</span>
                </div>
                <div className="sourcing-stat">
                  <span className="label">Cheapest now</span>
                  <span className="num profit">{money(low, currency)}</span>
                </div>
              </div>
              <div className="sourcing-retailers">
                {deal.links
                  .slice()
                  .sort((a, b) => a.price - b.price)
                  .map((link) => {
                    const logo = retailerLogo(link.store)
                    const label = `${link.store}, ${money(link.price, currency)}${
                      link.source === 'found' ? ', also found' : ''
                    }`
                    return (
                      <a
                        key={link.url}
                        className="sourcing-retailer"
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={label}
                        title={label}
                      >
                        {logo ? (
                          <img className="sourcing-logo" src={logo} alt="" />
                        ) : (
                          <span className="sourcing-logo sourcing-logo-fallback">{link.store.slice(0, 1)}</span>
                        )}
                        <span className="num">{money(link.price, currency)}</span>
                      </a>
                    )
                  })}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
