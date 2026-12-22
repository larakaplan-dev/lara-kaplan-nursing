import { describe, it, expect } from 'vitest'
import { lotStatus, lotAvailability } from './vaccineLots'

const TODAY = '2026-12-22'

function lot(overrides: Partial<{ remaining_quantity: number; expiry_date: string; active: boolean }> = {}) {
  return { remaining_quantity: 20, expiry_date: '2027-06-30', active: true, ...overrides }
}

describe('lotStatus', () => {
  it('reports a lot with no remaining doses as depleted', () => {
    expect(lotStatus(lot({ remaining_quantity: 0 }), TODAY).state).toBe('depleted')
  })

  it('reports a lot past its expiry date as expired even with doses remaining', () => {
    expect(lotStatus(lot({ expiry_date: '2026-12-21' }), TODAY).state).toBe('expired')
  })

  it('treats a lot expiring today as still usable', () => {
    expect(lotStatus(lot({ expiry_date: '2026-12-22' }), TODAY).state).toBe('active')
  })

  it('flags low stock at 5 doses or fewer', () => {
    expect(lotStatus(lot({ remaining_quantity: 5 }), TODAY).lowStock).toBe(true)
    expect(lotStatus(lot({ remaining_quantity: 6 }), TODAY).lowStock).toBe(false)
  })

  it('flags a lot expiring within 30 days as expiring soon', () => {
    // 2026-12-22 + 30 days = 2027-01-21
    expect(lotStatus(lot({ expiry_date: '2027-01-21' }), TODAY).expiringSoon).toBe(true)
    expect(lotStatus(lot({ expiry_date: '2027-01-22' }), TODAY).expiringSoon).toBe(false)
  })
})

describe('lotAvailability', () => {
  it('allows a lot with doses that has not expired by the administered date', () => {
    expect(lotAvailability(lot({ remaining_quantity: 1, expiry_date: '2027-01-31' }), '2027-01-31')).toBe('usable')
  })

  it('blocks a lot that expired before the administered date', () => {
    expect(lotAvailability(lot({ expiry_date: '2027-01-30' }), '2027-01-31')).toBe('expired')
  })

  it('blocks a lot with no remaining doses', () => {
    expect(lotAvailability(lot({ remaining_quantity: 0 }), '2026-12-22')).toBe('empty')
  })

  it('blocks a lot that has been deactivated', () => {
    expect(lotAvailability(lot({ active: false }), '2026-12-22')).toBe('inactive')
  })
})
