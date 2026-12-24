import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { GET } from '../route'

const inv = (id: string, total: number, status: string, method: string | null) =>
  [{ id, invoice_number: `INV-${id}`, grand_total_cents: total, status, payment_method: method }]

const ROWS = [
  { // zero-patient ante natal class, paid cash
    id: 'a1', starts_at: '2026-12-02T08:00:00Z', consult_type: 'Ante natal class', status: 'completed', notes: 'Couple, 2nd baby',
    parents: { client_name: 'Jane Smith' }, appointment_patients: [], invoices: inv('1', 30000, 'paid', 'Cash'),
  },
  {
    id: 'a2', starts_at: '2026-12-05T08:00:00Z', consult_type: 'Bris', status: 'completed', notes: null,
    parents: { client_name: 'Sam Cohen' }, appointment_patients: [{ patients: { baby_name: 'Noah' } }],
    invoices: inv('2', 120000, 'paid', 'EFT / Card'),
  },
  {
    id: 'a3', starts_at: '2026-12-09T08:00:00Z', consult_type: 'Clinic', status: 'scheduled', notes: null,
    parents: { client_name: 'Amy Lee' }, appointment_patients: [{ patients: { baby_name: 'Mia' } }],
    invoices: inv('3', 45000, 'sent', null),
  },
  {
    id: 'a4', starts_at: '2026-12-10T08:00:00Z', consult_type: 'Consult Vaccine', status: 'completed', notes: null,
    parents: { client_name: 'Amy Lee' }, appointment_patients: [{ patients: { baby_name: 'Mia' } }, { patients: { baby_name: 'Leo' } }],
    invoices: inv('4', 60000, 'paid', 'Cash at Clinic'),
  },
  { // no invoice yet
    id: 'a5', starts_at: '2026-12-11T08:00:00Z', consult_type: 'Clinic', status: 'scheduled', notes: null,
    parents: { client_name: 'Zed Park' }, appointment_patients: [], invoices: [],
  },
]

function get(qs: string) {
  return GET(new NextRequest(new URL(`http://localhost/api/appointments/summary${qs}`)))
}

beforeEach(() => vi.clearAllMocks())

describe('GET /api/appointments/summary', () => {
  it('aggregates counts by Consult Type and totals by Payment Method', async () => {
    const client = makeClient({ data: ROWS, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await get('?month=2026-12')
    expect(res.status).toBe(200)
    const { snapshot } = await res.json()

    expect(snapshot).toEqual({
      total: 5,
      by_consult_type: { 'Ante natal class': 1, Bris: 1, 'Consult Vaccine': 1, Clinic: 2 },
      billed_cents: 255000,
      paid_eft_card_cents: 120000,
      paid_cash_cents: 30000,
      paid_cash_at_clinic_cents: 60000,
      unpaid_cents: 45000,
    })
    expect(client._chain.gte).toHaveBeenCalledWith('starts_at', '2026-12-01')
    expect(client._chain.lt).toHaveBeenCalledWith('starts_at', '2027-01-01')
    expect(client._chain.neq).toHaveBeenCalledWith('status', 'cancelled')
  })

  it('returns spreadsheet-style rows with patient names and payment status', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: ROWS, error: null }))
    const { rows } = await (await get('?month=2026-12')).json()

    expect(rows[0]).toEqual({
      appointment_id: 'a1', date: '2026-12-02', parent_name: 'Jane Smith', patient_names: [],
      consult_type: 'Ante natal class', notes: 'Couple, 2nd baby',
      invoice_id: '1', invoice_number: 'INV-1', fee_cents: 30000, payment_status: 'Paid Cash',
    })
    expect(rows[1].payment_status).toBe('Paid (EFT / Card)')
    expect(rows[2].payment_status).toBe('Unpaid')
    expect(rows[3]).toMatchObject({ patient_names: ['Mia', 'Leo'], payment_status: 'Paid Cash at Clinic' })
    expect(rows[4]).toMatchObject({ invoice_id: null, fee_cents: 0, payment_status: 'Unpaid' })
  })

  it('rejects a malformed month', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: [], error: null }))
    expect((await get('?month=2026-13')).status).toBe(400)
    expect((await get('')).status).toBe(400)
  })
})
