export type CarrierId =
  | 'ups'
  | 'usps'
  | 'fedex'
  | 'dhl'
  | 'amazon'
  | 'ontrac'
  | 'lasership'
  | 'unknown'

export const CARRIER_LABELS: Record<CarrierId, string> = {
  ups: 'UPS',
  usps: 'USPS',
  fedex: 'FedEx',
  dhl: 'DHL',
  amazon: 'Amazon Logistics',
  ontrac: 'OnTrac',
  lasership: 'LaserShip',
  unknown: 'Unknown carrier'
}

export function normalizeTrackingNumber(tracking: string): string {
  return tracking.replace(/[\s-]/g, '').trim()
}

export function detectCarrier(tracking: string): CarrierId {
  const value = normalizeTrackingNumber(tracking).toUpperCase()
  if (!value) return 'unknown'

  // UPS — 1Z + 16 alphanumeric (also tolerates 1Z + 6 char account + 10+ digits)
  if (/^1Z[A-Z0-9]{16}$/.test(value)) return 'ups'
  if (/^1Z/.test(value) && value.length >= 14 && value.length <= 20) return 'ups'

  // Amazon Logistics
  if (/^(TBA|TBM|TBC|TBP|TMA)[A-Z0-9]+$/.test(value)) return 'amazon'

  // OnTrac — C/D + 14 digits
  if (/^[CD]\d{14}$/.test(value)) return 'ontrac'

  // LaserShip — LS or 1LS prefix patterns
  if (/^(1LS|LS)\d+/i.test(value)) return 'lasership'

  // DHL — 10-11 digits, JD/JJD prefix, GM prefix
  if (/^(JD|JJD|GM)\d+/i.test(value)) return 'dhl'
  if (/^\d{10,11}$/.test(value) && !/^9/.test(value)) return 'dhl'

  // USPS — 20-22 digits starting with 9x, or 13 char alphanumeric (PRIORITY)
  if (/^(94|93|92|91|90|82|70|23|13)\d{18,20}$/.test(value)) return 'usps'
  if (/^420\d{5}9\d{15,21}$/.test(value)) return 'usps'
  if (/^[A-Z]{2}\d{9}US$/.test(value)) return 'usps'
  if (/^\d{20,22}$/.test(value) && /^9/.test(value)) return 'usps'

  // FedEx — 12, 15, 20, 22 digits; 96xx SmartPost
  if (/^\d{12}$/.test(value)) return 'fedex'
  if (/^\d{15}$/.test(value)) return 'fedex'
  if (/^\d{20}$/.test(value)) return 'fedex'
  if (/^\d{22}$/.test(value)) return 'fedex'
  if (/^96\d{20}$/.test(value)) return 'fedex'
  if (/^61\d{18}$/.test(value)) return 'fedex'

  // Generic long numeric — lean USPS then FedEx
  if (/^\d{18,26}$/.test(value)) return 'usps'

  return 'unknown'
}

export function carrierLabel(id: string): string {
  return CARRIER_LABELS[id as CarrierId] || id.toUpperCase()
}
