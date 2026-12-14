import type { GiftCard } from './types'

/** Balance-weighted average gift-card discount for an order group. */
export function computeGiftCardGroupDiscount(
  cards: Pick<GiftCard, 'balance' | 'discountPercent' | 'status'>[]
): number {
  let weight = 0
  let weighted = 0
  for (const card of cards) {
    if (card.status === 'spent' || card.status === 'expired') continue
    if (!(card.balance > 0)) continue
    const rate = Math.min(100, Math.max(0, Number(card.discountPercent) || 0))
    weight += card.balance
    weighted += card.balance * rate
  }
  if (weight <= 0) return 0
  return Math.round((weighted / weight) * 100) / 100
}

export function giftCardGroupFaceTotal(
  cards: Pick<GiftCard, 'balance' | 'status'>[]
): number {
  return cards
    .filter((card) => card.status === 'active' && card.balance > 0)
    .reduce((sum, card) => sum + card.balance, 0)
}
