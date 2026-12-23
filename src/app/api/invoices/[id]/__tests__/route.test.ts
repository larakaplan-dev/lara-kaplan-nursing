import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient, makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { GET, PUT } from '../route'

const INVOICE_ID = '33333333-3333-4333-8333-333333333333'

const INVOICE = {
  id: INVOICE_ID,
  invoice_number: 'INV-001',
  patient_name: 'Baby Smith',
  status: 'sent',
}

function put(body: unknown) {
  return PUT(
    new NextRequest(new URL(`http://localhost/api/invoices/${INVOICE_ID}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: INVOICE_ID }) },
  )
}

beforeEach(() => vi.clearAllMocks())

// ── PUT /api/invoices/[id] — draft line editing ───────────────────────────────

const NEW_SERVICE_LINE = {
  service_date: '2026-05-28',
  description: 'Consult',
  procedure_code: '0001',
  unit_price_cents: 30000,
  quantity: 1,
}

describe('PUT /api/invoices/[id] line editing', () => {
  it.each(['sent', 'paid'])('returns 409 and does not touch lines when the invoice is %s', async (status) => {
    const client = makeClient({ data: { ...INVOICE, status }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ service_lines: [NEW_SERVICE_LINE] })

    expect(res.status).toBe(409)
    expect(client.rpc).not.toHaveBeenCalled()
  })

  it('replaces lines atomically via RPC on a draft and returns the recalculated invoice', async () => {
    const recalculated = { ...INVOICE, status: 'draft', grand_total_cents: 30000 }
    const client = makeClient(
      { data: { ...INVOICE, status: 'draft' }, error: null },
      { data: recalculated, error: null },
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ service_lines: [NEW_SERVICE_LINE], vaccine_lines: [] })

    expect(res.status).toBe(200)
    expect(client.rpc).toHaveBeenCalledWith('replace_invoice_lines', {
      p_invoice_id: INVOICE_ID,
      p_service_lines: [NEW_SERVICE_LINE],
      p_vaccine_lines: [],
    })
    expect((await res.json()).invoice.grand_total_cents).toBe(30000)
  })

  it('returns 409 when a replacement line bills a vaccination already on another invoice', async () => {
    const client = makeClient(
      { data: { ...INVOICE, status: 'draft' }, error: null },
      { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({
      vaccine_lines: [{ vaccine_name: 'MMR', tariff_code: '8101', unit_price_cents: 90000, quantity: 1, vaccination_record_id: '55555555-5555-4555-8555-555555555555' }],
    })

    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/already billed/i)
  })

  it.each([
    ['LK006', 409], // invoice left draft between the status check and the RPC
    ['LK007', 422], // patient or vaccination not under this parent
    ['P0002', 404], // invoice vanished
  ])('maps RPC error %s to HTTP %i', async (code, status) => {
    const client = makeClient(
      { data: { ...INVOICE, status: 'draft' }, error: null },
      { data: null, error: { message: 'rpc error', code } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ service_lines: [NEW_SERVICE_LINE] })

    expect(res.status).toBe(status)
  })

  it('returns 500 when the replace_invoice_lines RPC fails', async () => {
    const client = makeClient(
      { data: { ...INVOICE, status: 'draft' }, error: null },
      { data: null, error: { message: 'boom' } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ service_lines: [NEW_SERVICE_LINE] })

    expect(res.status).toBe(500)
  })
})

// ── PUT /api/invoices/[id] — draft header (patient attribution) ───────────────

describe('PUT /api/invoices/[id] header patient', () => {
  const AVA = '11111111-1111-4111-8111-111111111111'

  it.each(['sent', 'paid'])('returns 409 when changing the billed patient on a %s invoice', async (status) => {
    const client = makeClient({ data: { ...INVOICE, status }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ patient_id: AVA, patient_name: 'Ava' })

    expect(res.status).toBe(409)
    expect(client._chain.update).not.toHaveBeenCalled()
  })

  it('updates the header patient and name on a draft, including clearing it for a parent-only invoice', async () => {
    const client = makeClient({ data: { ...INVOICE, status: 'draft' }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ patient_id: null, patient_name: 'Jane Smith', patient_dob: null })

    expect(res.status).toBe(200)
    expect(client._chain.update).toHaveBeenCalledWith({ patient_id: null, patient_name: 'Jane Smith', patient_dob: null })
  })

  it('returns 400 for an invalid patient_id', async () => {
    const client = makeClient({ data: { ...INVOICE, status: 'draft' }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ patient_id: 'nope' })

    expect(res.status).toBe(400)
  })
})

// ── PUT /api/invoices/[id] — Payment Method ───────────────────────────────────

describe('PUT /api/invoices/[id] payment method', () => {
  it('returns 400 when marking an invoice paid without a payment_method', async () => {
    const client = makeClient({ data: INVOICE, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ status: 'paid' })

    expect(res.status).toBe(400)
    expect(client.from).not.toHaveBeenCalled()
  })

  it.each(['EFT / Card', 'Cash', 'Cash at Clinic'])(
    'persists payment_method "%s" when marking paid',
    async (method) => {
      const client = makeClient({ data: { ...INVOICE, status: 'paid', payment_method: method }, error: null })
      vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

      const res = await put({ status: 'paid', payment_method: method })

      expect(res.status).toBe(200)
      expect(client._chain.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'paid', payment_method: method }),
      )
      expect((await res.json()).invoice.payment_method).toBe(method)
    },
  )

  it('returns 400 for an unknown payment_method', async () => {
    const client = makeClient({ data: INVOICE, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ status: 'paid', payment_method: 'Bitcoin' })

    expect(res.status).toBe(400)
    expect(client.from).not.toHaveBeenCalled()
  })

  it('still allows non-paid status changes without a payment_method', async () => {
    const client = makeClient({ data: { ...INVOICE, status: 'sent' }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await put({ status: 'sent' })

    expect(res.status).toBe(200)
  })
})

// ── GET /api/invoices/[id] — per-line patient names ───────────────────────────

describe('GET /api/invoices/[id] patient attribution', () => {
  const AVA = '11111111-1111-4111-8111-111111111111'
  const BEN = '44444444-4444-4444-8444-444444444444'

  function mockTables(tables: Record<string, { data: unknown; error: null }>) {
    const from = vi.fn((table: string) => makeChain(tables[table] ?? { data: [], error: null }))
    vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>)
    return from
  }

  const get = () => GET(
    new NextRequest(new URL(`http://localhost/api/invoices/${INVOICE_ID}`)),
    { params: Promise.resolve({ id: INVOICE_ID }) },
  )

  it('returns each line with the name of the patient it is attributed to', async () => {
    mockTables({
      invoices: { data: INVOICE, error: null },
      invoice_service_lines: { data: [{ id: 's1', patient_id: AVA }, { id: 's2', patient_id: null }], error: null },
      invoice_vaccine_lines: { data: [{ id: 'v1', patient_id: BEN }], error: null },
      patients: { data: [{ id: AVA, baby_name: 'Ava' }, { id: BEN, baby_name: null }], error: null },
    })

    const { invoice } = await (await get()).json()

    expect(invoice.service_lines.map((l: { patient_name: string | null }) => l.patient_name)).toEqual(['Ava', null])
    expect(invoice.vaccine_lines[0].patient_name).toBe('Unnamed baby')
  })

  it('does not query patients for an invoice with no attributed lines', async () => {
    const from = mockTables({
      invoices: { data: INVOICE, error: null },
      invoice_service_lines: { data: [{ id: 's1', patient_id: null }], error: null },
    })

    const res = await get()

    expect(res.status).toBe(200)
    expect(from).not.toHaveBeenCalledWith('patients')
  })
})
