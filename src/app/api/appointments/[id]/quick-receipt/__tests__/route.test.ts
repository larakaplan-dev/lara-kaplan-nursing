import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { POST } from '../route'

const ID = '44444444-4444-4444-8444-444444444444'
const PARENT_ID = '22222222-2222-4222-8222-222222222222'
const PATIENT_ID = '11111111-1111-4111-8111-111111111111'
const INVOICE_ID = '33333333-3333-4333-8333-333333333333'

const APPT = {
  id: ID,
  parent_id: PARENT_ID,
  starts_at: '2026-12-28T09:00:00.000Z',
  consult_type: 'Clinic',
  status: 'scheduled',
  parents: { client_name: 'Jane Smith' },
  appointment_patients: [{ patient_id: PATIENT_ID }],
}
const DRAFT = { id: INVOICE_ID, invoice_number: 'INV-009', patient_name: 'Jane Smith' }
const PAID = { ...DRAFT, status: 'paid', payment_method: 'Cash at Clinic', appointment_id: ID }

const SERVICE_LINE = {
  patient_id: PATIENT_ID, service_date: '2026-12-28', description: 'Clinic consult',
  procedure_code: '0190', unit_price_cents: 45000, quantity: 1, total_cents: 45000,
}
const BODY = {
  payment_method: 'Cash at Clinic',
  service_lines: [SERVICE_LINE],
  services_total_cents: 45000,
  grand_total_cents: 45000,
}

function setup() {
  const appointments = makeChain({ data: APPT, error: null })
  const invoices = makeChain({ data: PAID, error: null })
  const rpcChain = makeChain({ data: DRAFT, error: null })
  const client = {
    from: vi.fn((table: string) => (table === 'invoices' ? invoices : appointments)),
    rpc: vi.fn().mockReturnValue(rpcChain),
  }
  vi.mocked(createAdminClient).mockReturnValue(client as never)
  return { client, invoices }
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
function post(body: unknown) {
  return new NextRequest(new URL(`http://localhost/api/appointments/${ID}/quick-receipt`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => vi.clearAllMocks())

describe('POST /api/appointments/[id]/quick-receipt', () => {
  it('creates a Paid invoice linked to the appointment and its parent', async () => {
    const { client, invoices } = setup()

    const res = await POST(post(BODY), ctx(ID))

    expect(res.status).toBe(201)
    expect((await res.json()).invoice.status).toBe('paid')
    expect(client.rpc).toHaveBeenCalledWith(
      'create_invoice_with_lines',
      expect.objectContaining({
        p_invoice: expect.objectContaining({ parent_id: PARENT_ID, invoice_date: '2026-12-28' }),
        p_service_lines: [SERVICE_LINE],
      }),
    )
    expect(invoices.update).toHaveBeenCalledWith({
      appointment_id: ID, status: 'paid', payment_method: 'Cash at Clinic',
    })
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'invoices', INVOICE_ID, expect.any(String), { appointment_id: ID })
  })

  it('rejects EFT / Card, which is not a clinic cash receipt', async () => {
    const { client } = setup()
    const res = await POST(post({ ...BODY, payment_method: 'EFT / Card' }), ctx(ID))
    expect(res.status).toBe(400)
    expect(client.rpc).not.toHaveBeenCalled()
  })

  it('rejects a non-UUID appointment id', async () => {
    setup()
    expect((await POST(post(BODY), ctx('abc'))).status).toBe(400)
  })
})
