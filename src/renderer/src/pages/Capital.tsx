import { useEffect, useState, type JSX } from 'react'
import { GiftCards } from './GiftCards'
import type { CapitalAccount, GiftCard, GiftCardMarketRate, GiftCardOrderGroup } from '@shared/types'

function emptyBook(): CapitalAccount {
  return {
    id: 0,
    name: 'Gift cards',
    kind: 'gift_card',
    available: 0,
    creditLimit: null,
    notes: '',
    createdAt: '',
    updatedAt: ''
  }
}

export function Capital({
  account,
  cards,
  orderGroups,
  currency,
  onRefresh
}: {
  account: CapitalAccount | null
  cards: GiftCard[]
  orderGroups: GiftCardOrderGroup[]
  currency: string
  onRefresh: () => Promise<void>
}): JSX.Element {
  const [rates, setRates] = useState<GiftCardMarketRate[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function loadRates(): Promise<void> {
    setLoading(true)
    setError('')
    const result = await window.api.giftCardRates()
    setLoading(false)
    if (!result.ok || !result.data) {
      setError(result.error || 'Could not load CardBear rates')
      return
    }
    setRates(result.data)
  }

  useEffect(() => {
    void loadRates()
  }, [])

  return (
    <>
      <div className="toolbar">
        <div className="badge">CardBear</div>
        <button className="btn" type="button" disabled={loading} onClick={() => void loadRates()}>
          {loading ? 'Refreshing' : 'Refresh rates'}
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="metrics">
        {(rates.length ? rates : Array.from({ length: 4 }, () => null)).map((rate, index) => (
          <article className="card metric" key={rate?.retailer || index}>
            <div className="rate-retailer">
              {rate?.retailerImage ? (
                <img src={rate.retailerImage} alt={rate.retailer} />
              ) : (
                <span className="label">{rate?.retailer || '—'}</span>
              )}
            </div>
            <div className="value">{rate?.discount == null ? '—' : `${rate.discount}%`}</div>
            <div className="rate-seller">
              {rate?.logoUrl ? <img src={rate.logoUrl} alt="" /> : null}
              {rate?.offerUrl && rate.seller ? (
                <a href={rate.offerUrl} target="_blank" rel="noreferrer">
                  {rate.seller}
                </a>
              ) : (
                <span className="hint">{loading ? 'Checking CardBear' : 'No offer'}</span>
              )}
            </div>
          </article>
        ))}
      </div>

      <GiftCards
        embedded
        account={account ?? emptyBook()}
        cards={cards}
        orderGroups={orderGroups}
        currency={currency}
        onBack={() => undefined}
        onRefresh={onRefresh}
      />
    </>
  )
}
