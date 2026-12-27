import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient, makeChain } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { GET, POST, PUT, DELETE } from '../route'

const PATIENT_ID  = '11111111-1111-4111-8111-111111111111'
const RECORD_ID   = '22222222-2222-4222-8222-222222222222'
const INVALID_ID  = 'not-a-uuid'

function req(url: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new NextRequest(new URL(url, 'http://localhost'), init as any)
}

function params(id: string) {
  return { params: Promise.resolve({ id }) }
}

beforeEach(() => vi.clearAllMocks())

// ── POST /api/patients/[id]/vaccinations ──────────────────────────────────────

describe('POST /api/patients/[id]/vaccinations', () => {
  it('persists administered_by_third_party and third_party_notes', async () => {
    const record = {
      id: RECORD_ID,
      patient_id: PATIENT_ID,
      vaccine_name: 'Rotarix',
      administered_date: '2026-05-28',
      administered_by_third_party: true,
      third_party_notes: 'Given by Dr Smith at City Clinic',
    }
    vi.mocked(createAdminClient).mockReturnValue(
      makeClient({ data: record, error: null }) as ReturnType<typeof createAdminClient>
    )

    const res = await POST(
      req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vaccine_name: 'Rotarix',
          administered_date: '2026-05-28',
          administered_by_third_party: true,
          third_party_notes: 'Given by Dr Smith at City Clinic',
        }),
      }),
      params(PATIENT_ID),
    )

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.record.administered_by_third_party).toBe(true)
    expect(body.record.third_party_notes).toBe('Given by Dr Smith at City Clinic')
  })
})

// ── POST: practice Vaccinations draw from a Vaccine Lot ──────────────────────

const LOT_ID     = '44444444-4444-4444-8444-444444444444'
const VACCINE_ID = '33333333-3333-4333-8333-333333333333'

function postVaccination(body: unknown) {
  return POST(
    req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    params(PATIENT_ID),
  )
}

describe('POST /api/patients/[id]/vaccinations — Vaccine Lots', () => {
  it('records a practice Vaccination through the lot RPC so stock is decremented atomically', async () => {
    const record = {
      id: RECORD_ID, patient_id: PATIENT_ID, vaccine_id: VACCINE_ID, vaccine_name: 'Hexaxim',
      administered_date: '2026-12-22', batch_number: 'HX1234', expiry_date: '2027-06-30',
      vaccine_lot_id: LOT_ID, administered_by_third_party: false,
    }
    const client = makeClient({ data: null, error: null }, { data: record, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await postVaccination({
      vaccine_id: VACCINE_ID,
      vaccine_name: 'Hexaxim',
      age_group_label: '6 Weeks',
      administered_date: '2026-12-22',
      site: 'Left Thigh',
      nappi_code: 'N1',
      price_cents: 90000,
      administered_by_third_party: false,
      vaccine_lot_id: LOT_ID,
    })

    expect(res.status).toBe(201)
    expect((await res.json()).record.batch_number).toBe('HX1234')
    expect(client.rpc).toHaveBeenCalledWith('record_practice_vaccination', {
      p_patient_id: PATIENT_ID,
      p_lot_id: LOT_ID,
      p_record: expect.objectContaining({
        vaccine_id: VACCINE_ID, vaccine_name: 'Hexaxim', administered_date: '2026-12-22',
        site: 'Left Thigh', price_cents: 90000,
      }),
    })
    expect(client.from).not.toHaveBeenCalledWith('vaccination_records')
    expect(logAudit).toHaveBeenCalledWith('CREATE', 'vaccination_records', RECORD_ID, expect.stringContaining('HX1234'))
  })

  it.each([
    ['LK001', 'Vaccine lot HX1234 expired on 2026-12-01', 422],
    ['LK002', 'Vaccine lot HX1234 has no remaining doses', 422],
    ['LK003', 'Vaccine lot HX1234 is inactive', 422],
    ['LK004', 'Vaccine lot HX1234 is for a different vaccine', 422],
    ['P0002', 'Vaccine lot not found', 404],
  ])('maps lot error %s ("%s") to HTTP %i without auditing', async (code, message, status) => {
    const client = makeClient({ data: null, error: null }, { data: null, error: { code, message } })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await postVaccination({
      vaccine_id: VACCINE_ID, vaccine_name: 'Hexaxim', administered_date: '2026-12-22', vaccine_lot_id: LOT_ID,
    })

    expect(res.status).toBe(status)
    expect((await res.json()).error).toBe(message)
    expect(logAudit).not.toHaveBeenCalled()
  })

  it('rejects a practice Vaccination with no Vaccine Lot', async () => {
    const client = makeClient({ data: null, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await postVaccination({
      vaccine_id: VACCINE_ID, vaccine_name: 'Hexaxim', administered_date: '2026-12-22',
      administered_by_third_party: false,
    })

    expect(res.status).toBe(400)
    expect(JSON.stringify(await res.json())).toMatch(/vaccine lot/i)
    expect(client.rpc).not.toHaveBeenCalled()
    expect(client.from).not.toHaveBeenCalled()
  })

  it('records an OCR-imported historical Vaccination without a lot and flags it, leaving stock untouched', async () => {
    const record = { id: RECORD_ID, patient_id: PATIENT_ID, vaccine_name: 'BCG', administered_date: '2025-03-01', ocr_imported: true }
    const client = makeClient({ data: record, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await postVaccination({ vaccine_name: 'BCG', administered_date: '2025-03-01', ocr_imported: true })

    expect(res.status).toBe(201)
    expect(client.rpc).not.toHaveBeenCalled()
    expect(client._chain.insert).toHaveBeenCalledWith([
      expect.objectContaining({ vaccine_name: 'BCG', ocr_imported: true, patient_id: PATIENT_ID }),
    ])
  })

  it('ignores a lot sent with a third-party Vaccination', async () => {
    const client = makeClient({ data: { id: RECORD_ID, vaccine_name: 'Rotarix', administered_date: '2026-05-28' }, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await postVaccination({
      vaccine_name: 'Rotarix', administered_date: '2026-05-28',
      administered_by_third_party: true, vaccine_lot_id: LOT_ID,
    })

    expect(res.status).toBe(201)
    expect(client.rpc).not.toHaveBeenCalled()
    expect(client._chain.insert).toHaveBeenCalledWith([
      expect.not.objectContaining({ vaccine_lot_id: expect.anything() }),
    ])
  })
})

// ── PUT /api/patients/[id]/vaccinations ───────────────────────────────────────

describe('PUT /api/patients/[id]/vaccinations', () => {
  it('marking a Vaccination third-party saves the fields and releases any lot in one RPC', async () => {
    const updated = {
      id: RECORD_ID,
      patient_id: PATIENT_ID,
      vaccine_name: 'Rotarix',
      administered_date: '2026-05-28',
      administered_by_third_party: true,
      third_party_notes: 'Given at well-baby clinic',
    }
    const client = makeClient({ data: null, error: null }, { data: updated, error: null })
    vi.mocked(createAdminClient).mockReturnValue(
      client as ReturnType<typeof createAdminClient>
    )

    const res = await PUT(
      req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordId: RECORD_ID,
          vaccine_name: 'Rotarix',
          administered_date: '2026-05-28',
          administered_by_third_party: true,
          third_party_notes: 'Given at well-baby clinic',
        }),
      }),
      params(PATIENT_ID),
    )

    expect(res.status).toBe(200)
    expect(client.rpc).toHaveBeenCalledWith('update_vaccination', {
      p_patient_id: PATIENT_ID,
      p_record_id: RECORD_ID,
      p_lot_id: null,
      p_fields: expect.objectContaining({
        administered_by_third_party: true,
        third_party_notes: 'Given at well-baby clinic',
      }),
    })
  })

  it('changes a practice Vaccination to another lot in the same RPC as the field edit', async () => {
    const NEW_LOT = '55555555-5555-4555-8555-555555555555'
    const updated = { id: RECORD_ID, patient_id: PATIENT_ID, vaccine_name: 'Hexaxim', administered_date: '2026-12-22',
      vaccine_lot_id: NEW_LOT, batch_number: 'HX9999', administered_by_third_party: false }
    const client = makeClient({ data: null, error: null }, { data: updated, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await PUT(
      req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordId: RECORD_ID, vaccine_name: 'Hexaxim', administered_date: '2026-12-22',
          site: 'Right Thigh', batch_number: 'TYPED-BY-HAND', expiry_date: '2030-01-01',
          administered_by_third_party: false, vaccine_lot_id: NEW_LOT,
        }),
      }),
      params(PATIENT_ID),
    )

    expect(res.status).toBe(200)
    expect((await res.json()).record.batch_number).toBe('HX9999')
    const [fn, args] = client.rpc.mock.calls[0]
    expect(fn).toBe('update_vaccination')
    expect(args).toMatchObject({ p_patient_id: PATIENT_ID, p_record_id: RECORD_ID, p_lot_id: NEW_LOT })
    expect(args.p_fields).toMatchObject({ site: 'Right Thigh', administered_date: '2026-12-22' })
    // batch and expiry come from the lot, never from the form
    expect(args.p_fields).not.toHaveProperty('batch_number')
    expect(args.p_fields).not.toHaveProperty('expiry_date')
  })

  it('returns 422 when the new lot is expired for the administered date', async () => {
    const client = makeClient(
      { data: null, error: null },
      { data: null, error: { code: 'LK001', message: 'Vaccine lot HX1 expired on 2026-12-01' } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await PUT(
      req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordId: RECORD_ID, vaccine_name: 'Hexaxim', administered_date: '2026-12-22', vaccine_lot_id: LOT_ID,
        }),
      }),
      params(PATIENT_ID),
    )

    expect(res.status).toBe(422)
    expect(logAudit).not.toHaveBeenCalled()
  })

  it('accepts administered_by_third_party: false with no notes (default case)', async () => {
    const updated = {
      id: RECORD_ID,
      patient_id: PATIENT_ID,
      vaccine_name: 'Infanrix',
      administered_date: '2026-05-28',
      administered_by_third_party: false,
      third_party_notes: null,
    }
    vi.mocked(createAdminClient).mockReturnValue(
      makeClient({ data: updated, error: null }) as ReturnType<typeof createAdminClient>
    )

    const res = await PUT(
      req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordId: RECORD_ID,
          vaccine_name: 'Infanrix',
          administered_date: '2026-05-28',
          administered_by_third_party: false,
        }),
      }),
      params(PATIENT_ID),
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.record.administered_by_third_party).toBe(false)
  })

  it('returns 400 for invalid patient UUID', async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      makeClient({ data: null, error: null }) as ReturnType<typeof createAdminClient>
    )
    const res = await PUT(
      req(`http://localhost/api/patients/${INVALID_ID}/vaccinations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recordId: RECORD_ID, vaccine_name: 'X', administered_date: '2026-01-01' }),
      }),
      params(INVALID_ID),
    )
    expect(res.status).toBe(400)
  })
})

// ── DELETE /api/patients/[id]/vaccinations ────────────────────────────────────

describe('DELETE /api/patients/[id]/vaccinations', () => {
  function del(recordId: string) {
    return DELETE(
      req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations?recordId=${recordId}`, { method: 'DELETE' }),
      params(PATIENT_ID),
    )
  }

  it('deletes through the RPC that returns the dose to its Vaccine Lot, and audits it', async () => {
    const client = makeClient({ data: null, error: null }, { data: null, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await del(RECORD_ID)

    expect(res.status).toBe(200)
    expect(client.rpc).toHaveBeenCalledWith('delete_vaccination', { p_record_id: RECORD_ID })
    expect(client.from).not.toHaveBeenCalledWith('vaccination_records')
    expect(logAudit).toHaveBeenCalledWith('DELETE', 'vaccination_records', RECORD_ID, expect.any(String))
  })

  it('returns 409 when the Vaccination is already on an Invoice', async () => {
    const client = makeClient(
      { data: null, error: null },
      { data: null, error: { code: 'LK005', message: 'Vaccination is on an invoice and cannot be deleted' } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await del(RECORD_ID)

    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/on an invoice/i)
    expect(logAudit).not.toHaveBeenCalled()
  })
})

// ── GET: billing status per Vaccination ──────────────────────────────────────

describe('GET /api/patients/[id]/vaccinations — billing status', () => {
  const INVOICE_ID = '99999999-9999-4999-8999-999999999999'

  function mockTables(tables: Record<string, { data: unknown; error: null }>) {
    const from = vi.fn((table: string) => makeChain(tables[table] ?? { data: [], error: null }))
    vi.mocked(createAdminClient).mockReturnValue({ from } as unknown as ReturnType<typeof createAdminClient>)
    return from
  }

  const get = () => GET(req(`http://localhost/api/patients/${PATIENT_ID}/vaccinations`), params(PATIENT_ID))

  it('reports the invoice each billed vaccination is on, and null for unbilled ones', async () => {
    mockTables({
      vaccination_records: { data: [{ id: 'billed' }, { id: 'unbilled' }], error: null },
      invoice_vaccine_lines: { data: [{ vaccination_record_id: 'billed', invoice_id: INVOICE_ID }], error: null },
    })

    const { records } = await (await get()).json()

    expect(records).toEqual([
      { id: 'billed', invoice_id: INVOICE_ID },
      { id: 'unbilled', invoice_id: null },
    ])
  })

  it('skips the invoice lookup when the patient has no vaccinations', async () => {
    const from = mockTables({ vaccination_records: { data: [], error: null } })

    const res = await get()

    expect(res.status).toBe(200)
    expect((await res.json()).records).toEqual([])
    expect(from).not.toHaveBeenCalledWith('invoice_vaccine_lines')
  })
})
