import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient, makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { GET, POST } from '../route'

const PATIENT_ID = '11111111-1111-4111-8111-111111111111'
const PARENT_ID  = '22222222-2222-4222-8222-222222222222'

const INVOICE = {
  id: '33333333-3333-4333-8333-333333333333',
  invoice_number: 'INV-001',
  patient_id: PATIENT_ID,
  parent_id: PARENT_ID,
  patient_name: 'Baby Smith',
  invoice_date: '2026-05-28',
  status: 'draft',
}

function req(url: string, body: unknown) {
  return new NextRequest(new URL(url, 'http://localhost'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => vi.clearAllMocks())

// ── POST /api/invoices ────────────────────────────────────────────────────────

describe('POST /api/invoices', () => {
  it('creates invoice and returns 201', async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      makeClient({ data: null, error: null }, { data: INVOICE, error: null }) as ReturnType<typeof createAdminClient>
    )
    const res = await POST(req('http://localhost/api/invoices', {
      patient_id: PATIENT_ID,
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
    }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.invoice.invoice_number).toBe('INV-001')
  })

  it('passes parent_id in the RPC payload', async () => {
    const client = makeClient(
      { data: null, error: null },
      { data: INVOICE, error: null }
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    await POST(req('http://localhost/api/invoices', {
      patient_id: PATIENT_ID,
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
    }))

    expect(client.rpc).toHaveBeenCalledWith(
      'create_invoice_with_lines',
      expect.objectContaining({
        p_invoice: expect.objectContaining({ parent_id: PARENT_ID }),
      })
    )
  })

  it('creates a zero-patient invoice for a parent (e.g. ante natal class) and returns 201', async () => {
    const client = makeClient(
      { data: null, error: null },
      { data: { ...INVOICE, patient_id: null, patient_name: 'Jane Smith' }, error: null }
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await POST(req('http://localhost/api/invoices', {
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
      patient_name: 'Jane Smith',
      service_lines: [{ description: 'Ante natal class', procedure_code: '0000', unit_price_cents: 50000, quantity: 1 }],
    }))

    expect(res.status).toBe(201)
    expect(client.rpc).toHaveBeenCalledWith(
      'create_invoice_with_lines',
      expect.objectContaining({
        p_invoice: expect.objectContaining({ parent_id: PARENT_ID }),
      })
    )
  })

  it('passes per-line patient_id for a multi-patient invoice in the RPC payload', async () => {
    const SIBLING_ID = '44444444-4444-4444-8444-444444444444'
    const client = makeClient({ data: null, error: null }, { data: INVOICE, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await POST(req('http://localhost/api/invoices', {
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
      service_lines: [{ description: 'Consult', procedure_code: '0001', unit_price_cents: 30000, quantity: 1, patient_id: PATIENT_ID }],
      vaccine_lines: [{ vaccine_name: 'MMR', tariff_code: '8101', unit_price_cents: 90000, quantity: 1, patient_id: SIBLING_ID }],
    }))

    expect(res.status).toBe(201)
    expect(client.rpc).toHaveBeenCalledWith(
      'create_invoice_with_lines',
      expect.objectContaining({
        p_service_lines: [expect.objectContaining({ patient_id: PATIENT_ID })],
        p_vaccine_lines: [expect.objectContaining({ patient_id: SIBLING_ID })],
      })
    )
  })

  it('returns 409 when a vaccination is already billed on another invoice line', async () => {
    const VACCINATION_ID = '55555555-5555-4555-8555-555555555555'
    const client = makeClient(
      { data: null, error: null },
      { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await POST(req('http://localhost/api/invoices', {
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
      vaccine_lines: [{ vaccine_name: 'MMR', tariff_code: '8101', unit_price_cents: 90000, quantity: 1, vaccination_record_id: VACCINATION_ID }],
    }))

    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/already billed/i)
  })

  it('returns 422 when a patient does not belong to the invoice parent (LK007)', async () => {
    const client = makeClient(
      { data: null, error: null },
      { data: null, error: { message: "Patient does not belong to this invoice's parent", code: 'LK007' } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await POST(req('http://localhost/api/invoices', {
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
      service_lines: [{ description: 'Consult', procedure_code: '0001', unit_price_cents: 30000, quantity: 1, patient_id: PATIENT_ID }],
    }))

    expect(res.status).toBe(422)
  })

  it('creates an invoice with a manual non-stock vaccine line (no vaccination_record_id)', async () => {
    const client = makeClient({ data: null, error: null }, { data: INVOICE, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await POST(req('http://localhost/api/invoices', {
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
      vaccine_lines: [{ vaccine_name: 'Non-stock vaccine', tariff_code: '8101', unit_price_cents: 45000, quantity: 1, vaccination_record_id: null }],
    }))

    expect(res.status).toBe(201)
  })

  it('returns 400 when a line patient_id is not a valid UUID', async () => {
    const client = makeClient({ data: null, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client as ReturnType<typeof createAdminClient>)

    const res = await POST(req('http://localhost/api/invoices', {
      parent_id: PARENT_ID,
      invoice_date: '2026-05-28',
      service_lines: [{ description: 'Consult', procedure_code: '0001', unit_price_cents: 30000, quantity: 1, patient_id: 'nope' }],
    }))

    expect(res.status).toBe(400)
    expect(client.rpc).not.toHaveBeenCalled()
  })

  it('returns 400 when parent_id is not a valid UUID', async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      makeClient({ data: null, error: null }) as ReturnType<typeof createAdminClient>
    )
    const res = await POST(req('http://localhost/api/invoices', {
      patient_id: PATIENT_ID,
      parent_id: 'not-a-uuid',
      invoice_date: '2026-05-28',
    }))
    expect(res.status).toBe(400)
  })
})

// ── GET /api/invoices?patient_id= — patient appears on lines (ADR-0001) ───────

describe('GET /api/invoices filtered by patient', () => {
  function mockTables(tables: Record<string, { data: unknown; error: null }>) {
    const chains: Record<string, ReturnType<typeof makeChain>> = {}
    const from = vi.fn((table: string) => (chains[table] = makeChain(tables[table] ?? { data: [], error: null })))
    vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>)
    return chains
  }

  const get = (query: string) => GET(new NextRequest(new URL(`http://localhost/api/invoices${query}`)))

  it('includes multi-patient invoices where the patient is attributed on a line', async () => {
    const chains = mockTables({
      invoices: { data: [], error: null },
      invoice_service_lines: { data: [{ invoice_id: 'inv-a' }], error: null },
      invoice_vaccine_lines: { data: [{ invoice_id: 'inv-b' }, { invoice_id: 'inv-a' }], error: null },
    })

    await get(`?patient_id=${PATIENT_ID}`)

    expect(chains.invoices.or).toHaveBeenCalledWith(`patient_id.eq.${PATIENT_ID},id.in.(inv-a,inv-b)`)
  })

  it('falls back to the header patient when no line is attributed to them', async () => {
    const chains = mockTables({ invoices: { data: [], error: null } })

    await get(`?patient_id=${PATIENT_ID}`)

    expect(chains.invoices.eq).toHaveBeenCalledWith('patient_id', PATIENT_ID)
  })

  it('does not filter by patient when none is requested', async () => {
    const chains = mockTables({ invoices: { data: [], error: null } })

    await get('')

    expect(chains.invoices.or).not.toHaveBeenCalled()
    expect(chains.invoices.eq).not.toHaveBeenCalledWith('patient_id', expect.anything())
  })

  it('rejects a patient_id that is not a UUID', async () => {
    mockTables({})
    const res = await get('?patient_id=nope')
    expect(res.status).toBe(400)
  })
})
