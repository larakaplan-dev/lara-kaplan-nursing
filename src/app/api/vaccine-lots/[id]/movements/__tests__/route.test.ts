import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { makeClient } from '@/test-helpers/supabase-mock'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { GET, POST } from '../route'

const LOT_ID = '44444444-4444-4444-8444-444444444444'

function post(id: string, body: unknown) {
  return POST(
    new NextRequest(new URL(`http://localhost/api/vaccine-lots/${id}/movements`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  )
}

const LOT_AFTER = {
  id: LOT_ID, vaccine_id: '33333333-3333-4333-8333-333333333333', batch_number: 'HX1234',
  expiry_date: '2027-06-30', initial_quantity: 10, remaining_quantity: 8, active: true,
}

beforeEach(() => vi.clearAllMocks())

describe('GET /api/vaccine-lots/[id]/movements', () => {
  it("returns the lot's Stock Movement ledger, newest first", async () => {
    const movements = [
      { id: 'm2', lot_id: LOT_ID, movement_type: 'wastage', quantity_delta: -2, reason: 'Vial dropped',
        vaccination_record_id: null, created_at: '2026-12-22T09:00:00Z' },
      { id: 'm1', lot_id: LOT_ID, movement_type: 'receive', quantity_delta: 10, reason: null,
        vaccination_record_id: null, created_at: '2026-12-01T09:00:00Z' },
    ]
    const client = makeClient({ data: movements, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await GET(
      new NextRequest(new URL(`http://localhost/api/vaccine-lots/${LOT_ID}/movements`)),
      { params: Promise.resolve({ id: LOT_ID }) },
    )

    expect(res.status).toBe(200)
    expect((await res.json()).movements).toEqual(movements)
    expect(client.from).toHaveBeenCalledWith('stock_movements')
    expect(client._chain.eq).toHaveBeenCalledWith('lot_id', LOT_ID)
    expect(client._chain.order).toHaveBeenCalledWith('created_at', { ascending: false })
  })

  it('returns 400 for an invalid lot id', async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeClient({ data: [], error: null }))
    const res = await GET(
      new NextRequest(new URL('http://localhost/api/vaccine-lots/nope/movements')),
      { params: Promise.resolve({ id: 'nope' }) },
    )
    expect(res.status).toBe(400)
  })
})

describe('POST /api/vaccine-lots/[id]/movements', () => {
  it('records wastage as a negative Stock Movement with its reason and audits it', async () => {
    const client = makeClient({ data: null, error: null }, { data: LOT_AFTER, error: null })
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await post(LOT_ID, { movement_type: 'wastage', doses: 2, reason: 'Vial dropped' })

    expect(res.status).toBe(201)
    expect((await res.json()).lot.remaining_quantity).toBe(8)
    expect(client.rpc).toHaveBeenCalledWith('record_stock_movement', {
      p_lot_id: LOT_ID,
      p_movement_type: 'wastage',
      p_quantity_delta: -2,
      p_reason: 'Vial dropped',
    })
    expect(logAudit).toHaveBeenCalledWith('UPDATE', 'vaccine_lots', LOT_ID,
      expect.stringContaining('wastage'), { movement_type: 'wastage', quantity_delta: -2 })
  })

  it('returns 409 when the movement would take remaining doses below zero', async () => {
    const client = makeClient(
      { data: null, error: null },
      {
        data: null,
        error: {
          code: '23514',
          message: 'new row for relation "vaccine_lots" violates check constraint "vaccine_lots_remaining_quantity_check"',
        },
      },
    )
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await post(LOT_ID, { movement_type: 'adjustment', quantity_delta: -50, reason: 'Stock count' })

    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/not enough doses/i)
    expect(logAudit).not.toHaveBeenCalled()
  })

  it('returns 404 when the Vaccine Lot does not exist', async () => {
    const client = makeClient(
      { data: null, error: null },
      { data: null, error: { code: 'P0002', message: 'Vaccine lot not found' } },
    )
    vi.mocked(createAdminClient).mockReturnValue(client)

    const res = await post(LOT_ID, { movement_type: 'wastage', doses: 1, reason: 'Broken' })

    expect(res.status).toBe(404)
  })
})
