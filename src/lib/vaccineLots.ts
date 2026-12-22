export type LotStatusInput = {
  remaining_quantity: number
  expiry_date: string
  active: boolean
}

export type LotState = 'active' | 'depleted' | 'expired'

export type LotStatus = {
  state: LotState
  lowStock: boolean
  expiringSoon: boolean
}

export const LOW_STOCK_THRESHOLD = 5
export const EXPIRING_SOON_DAYS = 30

/** Today's date (YYYY-MM-DD) in the practice's timezone, so expiry rules don't shift near midnight. */
export function practiceToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(now)
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Dates are ISO `YYYY-MM-DD` strings, which compare correctly as text. */
export function lotStatus(lot: LotStatusInput, today: string): LotStatus {
  const lowStock = lot.remaining_quantity <= LOW_STOCK_THRESHOLD
  const expiringSoon = lot.expiry_date <= addDays(today, EXPIRING_SOON_DAYS)

  let state: LotState = 'active'
  if (lot.remaining_quantity <= 0) state = 'depleted'
  else if (lot.expiry_date < today) state = 'expired'

  return { state, lowStock, expiringSoon }
}

export type LotAvailability = 'usable' | 'expired' | 'empty' | 'inactive'

/**
 * Whether a lot can supply a Vaccination given on `administeredDate`.
 * A lot is expired only if its expiry date is before the administered date.
 */
export function lotAvailability(lot: LotStatusInput, administeredDate: string): LotAvailability {
  if (!lot.active) return 'inactive'
  if (lot.remaining_quantity <= 0) return 'empty'
  if (lot.expiry_date < administeredDate) return 'expired'
  return 'usable'
}
