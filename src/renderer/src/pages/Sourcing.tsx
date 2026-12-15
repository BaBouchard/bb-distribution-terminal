import { useMemo, useState, type JSX } from 'react'
import { sourcingClient, type SourcingDeal } from '../data/sourcing'
import { money } from '../lib/format'

function bestPrice(deal: SourcingDeal): number {
  return Math.min(...deal.links.map((link) => link.price))
}

function spread(deal: SourcingDeal): number {
  return deal.clientPays - bestPrice(deal)
}

export function Sourcing({ currency }: { currency: string }): JSX.Element {
  const [query, setQuery] = useState('')
  const deals = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return [...sourcingClient.deals]
      .filter((deal) => {
        if (!needle) return true
        const haystack = [deal.title, ...deal.links.map((link) => link.store)].join(' ').toLowerCase()
        return haystack.includes(needle)
      })
      .sort((a, b) => spread(b) - spread(a))
  }, [query])

  const bestSpread = sourcingClient.deals.reduce((max, deal) => Math.max(max, spread(deal)), 0)

  return (
    <div>
      <div className="metrics">
        <article className="card metric">
          <div className="label">Client</div>
          <div className="value" style={{ fontSize: 22 }}>
            {sourcingClient.name}
          </div>
          <div className="hint">Buys these at a set price</div>
        </article>
        <article className="card metric">
          <div className="label">Deals still cheap</div>
          <div className="value">{sourcingClient.deals.length}</div>
          <div className="hint">{sourcingClient.reviewed} active deals checked</div>
        </article>
        <article className="card metric">
          <div className="label">Best spread</div>
          <div className="value profit">{money(bestSpread, currency)}</div>
          <div className="hint">Client price minus the cheapest store</div>
        </article>
      </div>

      <p className="hint">
        Prices checked {sourcingClient.checkedOn}. A Points4Days deal is listed only when a linked store is still
        selling it for less than {sourcingClient.name} pays. Their links are kept, and any other store found below that
        price is marked “also found.”
      </p>

      <div className="toolbar">
        <input
          className="search"
          value={query}
          placeholder="Search item or store"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="sourcing-grid">
        {deals.length === 0 ? <div className="card empty">No sourcing deals match that search.</div> : null}
        {deals.map((deal) => {
          const low = bestPrice(deal)
          const gain = spread(deal)
          return (
            <article className="card sourcing-card" key={deal.id}>
              <img className="sourcing-photo" src={deal.image} alt="" />
              <div className="sourcing-head">
                <h3>{deal.title}</h3>
                <span className="badge ok">+{money(gain, currency)}</span>
              </div>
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
              <div className="sourcing-links">
                {deal.links
                  .slice()
                  .sort((a, b) => a.price - b.price)
                  .map((link) => (
                    <a
                      key={link.url}
                      className="sourcing-link"
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span className="sourcing-store">{link.store}</span>
                      <span className="num">{money(link.price, currency)}</span>
                      {link.source === 'found' ? <span className="hint">Also found</span> : null}
                    </a>
                  ))}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
